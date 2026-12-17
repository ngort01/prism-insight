#!/usr/bin/env python3
"""
Internal HTTP API for PRISM US remote analysis & write-back (runs inside prism-worker).

Listens only on the internal Docker network (default 0.0.0.0:8787); never exposed
directly to the public internet. External requests enter through prism-dashboard's
/api/agent/* reverse proxy (behind Cloudflare Access and/or PRISM_API_TOKEN).

Endpoints:
  GET  /health     - Worker DB & trigger status + row counts
  GET  /context    - Latest trigger scan + candidates + holdings + watchlist + history
  POST /decisions  - Record AI BUY/WATCH/SKIP, SELL, or HOLD_REVIEW decisions and refresh dashboard JSON
  POST /export     - Re-export us_dashboard_data_en.json on demand
"""

from __future__ import annotations

import importlib.util
import json
import logging
import os
import sqlite3
import sys
import threading
import time
from datetime import datetime, timedelta
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from urllib.parse import parse_qs, urlparse

DEPLOY_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = DEPLOY_DIR.parent
if str(DEPLOY_DIR) not in sys.path:
    sys.path.insert(0, str(DEPLOY_DIR))
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import run_us_daily  # noqa: E402

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [agent-api] %(message)s",
)
logger = logging.getLogger("prism.agent_api")

MAX_BODY_BYTES = 1_048_576  # 1 MiB
MAX_SLOTS = 10
MAX_SAME_SECTOR = 3
MARKET_GATE_CACHE_TTL_SECONDS = int(os.environ.get("PRISM_MARKET_GATE_CACHE_TTL", "900"))
_WRITE_LOCK = threading.Lock()
_MARKET_GATE_LOCK = threading.Lock()
_MARKET_GATE_CACHE: tuple[float, dict[str, Any]] | None = None
_US_DATA_PREFETCH_MOD: Any = None
_ANALYSIS_STATUS_LOCK = threading.Lock()
_ANALYSIS_STATUS: dict[str, Any] = {
    "running": False,
    "last_started_at": None,
    "last_finished_at": None,
    "last_mode": None,
    "last_result": None,
    "last_error": None,
}


def _db_path() -> Path:
    return Path(os.environ.get("PRISM_DB_PATH", str(run_us_daily.DB_PATH)))


def _trigger_path() -> Path:
    return Path(os.environ.get("PRISM_US_TRIGGER_OUTPUT", str(run_us_daily.TRIGGER_OUTPUT_PATH)))


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(_db_path()), timeout=15.0)
    conn.row_factory = sqlite3.Row
    return conn


def _resolve_primary_account(conn: sqlite3.Connection) -> tuple[str, str]:
    """Match generate_us_dashboard_json.py's primary US account key so writes appear on the UI."""
    env_key = os.environ.get("PRISM_PAPER_ACCOUNT_KEY", "").strip()
    env_name = os.environ.get("PRISM_PAPER_ACCOUNT_NAME", "").strip()
    if env_key:
        return env_key, env_name or "US Paper"

    try:
        import yaml

        cfg_path = PROJECT_ROOT / "trading" / "config" / "kis_devlp.yaml"
        cfg = yaml.safe_load(cfg_path.read_text(encoding="utf-8")) if cfg_path.exists() else {}
        default_mode = str((cfg or {}).get("default_mode", "demo")).strip().lower()
        svr = "vps" if default_mode == "demo" else "prod"
        from trading import kis_auth as ka

        acct = ka.resolve_account(svr=svr, market="us")
        return str(acct["account_key"]), str(acct.get("name") or "US Paper")
    except Exception as exc:
        logger.debug("KIS primary account resolution unavailable (%s); checking DB.", exc)

    for table in ("us_stock_holdings", "us_trading_history"):
        try:
            row = conn.execute(
                f"SELECT account_key, account_name FROM {table} WHERE account_key IS NOT NULL LIMIT 1"
            ).fetchone()
            if row and row["account_key"]:
                return str(row["account_key"]), str(row["account_name"] or "US Paper")
        except sqlite3.OperationalError:
            pass

    return "paper-us", "US Paper"


def _safe_float(val: Any) -> float | None:
    if val is None or val == "":
        return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def _safe_int(val: Any) -> int | None:
    if val is None or val == "":
        return None
    try:
        return int(round(float(val)))
    except (TypeError, ValueError):
        return None


def _serialize_json_field(val: Any) -> str | None:
    if val is None:
        return None
    if isinstance(val, str):
        return val
    return json.dumps(val, ensure_ascii=False)


def _rows_to_dicts(rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    return [dict(r) for r in rows]


def _load_latest_triggers() -> dict[str, Any]:
    path = _trigger_path()
    if not path.exists():
        return {"exists": False, "path": str(path), "updated_at": None, "payload": None}
    stat = path.stat()
    updated_at = datetime.fromtimestamp(stat.st_mtime).isoformat(timespec="seconds")
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        return {
            "exists": True,
            "path": str(path),
            "updated_at": updated_at,
            "error": str(exc),
            "payload": None,
        }
    return {
        "exists": True,
        "path": str(path),
        "updated_at": updated_at,
        "payload": payload,
    }


def _table_count(conn: sqlite3.Connection, table: str) -> int:
    try:
        row = conn.execute(f"SELECT COUNT(*) AS c FROM {table}").fetchone()
        return int(row["c"]) if row else 0
    except sqlite3.OperationalError:
        return 0


def _build_agy_health() -> dict[str, Any]:
    enabled = os.environ.get("AGY_ANALYSIS_ENABLED", "false").lower() in {"1", "true", "yes", "on"}
    depth = os.environ.get("AGY_ANALYSIS_DEPTH", "compact").strip().lower() or "compact"
    model = os.environ.get("AGY_MODEL", "").strip() or "default"
    reports_dir = run_us_daily.REPORTS_DIR
    reports_count = len(list(reports_dir.glob("*.md"))) if reports_dir.is_dir() else 0
    try:
        import agy_client  # noqa: PLC0415

        auth = agy_client.check_auth()
    except Exception as exc:  # noqa: BLE001
        auth = {"available": False, "auth_mode": os.environ.get("AGY_AUTH_MODE", "oauth"), "authenticated": False, "detail": str(exc)}
    return {
        "enabled": enabled,
        "auth_mode": auth.get("auth_mode"),
        "available": bool(auth.get("available")),
        "authenticated": bool(auth.get("authenticated")),
        "detail": auth.get("detail"),
        "depth": depth,
        "model": model,
        "reports_count": reports_count,
    }


def build_health() -> dict[str, Any]:
    db_file = _db_path()
    trig_file = _trigger_path()
    counts: dict[str, int] = {}
    latest_candidate_date: str | None = None
    account_key: str | None = None

    if db_file.exists():
        with _connect() as conn:
            account_key, _ = _resolve_primary_account(conn)
            for table in (
                "us_analysis_performance_tracker",
                "us_stock_holdings",
                "us_watchlist_history",
                "us_trading_history",
                "us_holding_decisions",
            ):
                counts[table] = _table_count(conn, table)
            try:
                row = conn.execute(
                    "SELECT MAX(analysis_date) AS d FROM us_analysis_performance_tracker"
                ).fetchone()
                latest_candidate_date = row["d"] if row else None
            except sqlite3.OperationalError:
                pass

    return {
        "ok": True,
        "timestamp": datetime.now().isoformat(timespec="seconds"),
        "db_exists": db_file.exists(),
        "trigger_file_exists": trig_file.exists(),
        "trigger_updated_at": (
            datetime.fromtimestamp(trig_file.stat().st_mtime).isoformat(timespec="seconds")
            if trig_file.exists()
            else None
        ),
        "latest_candidate_date": latest_candidate_date,
        "primary_account_key": account_key,
        "counts": counts,
        "agy": _build_agy_health(),
    }


def _load_us_data_prefetch() -> Any:
    """Load prism-us/cores/data_prefetch.py without shadowing root cores.* packages."""
    global _US_DATA_PREFETCH_MOD
    if _US_DATA_PREFETCH_MOD is not None:
        return _US_DATA_PREFETCH_MOD
    path = PROJECT_ROOT / "prism-us" / "cores" / "data_prefetch.py"
    spec = importlib.util.spec_from_file_location("_prism_us_data_prefetch", str(path))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Could not load US data_prefetch from {path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    _US_DATA_PREFETCH_MOD = mod
    return mod


def _round_opt(val: Any, digits: int = 4) -> float | None:
    num = _safe_float(val)
    return round(num, digits) if num is not None else None


def build_us_market_gate(force_refresh: bool = False) -> dict[str, Any]:
    """Compute live US market regime, distribution days, and production buy-gate flags (fail-open, TTL-cached)."""
    global _MARKET_GATE_CACHE
    now_mono = time.monotonic()
    with _MARKET_GATE_LOCK:
        if (
            not force_refresh
            and _MARKET_GATE_CACHE is not None
            and (now_mono - _MARKET_GATE_CACHE[0]) < MARKET_GATE_CACHE_TTL_SECONDS
        ):
            return dict(_MARKET_GATE_CACHE[1])

    try:
        import yfinance as yf

        from cores import buy_gate, regime_policy
        from prism_core import deceptive_bull, entry_score_policy, sideways_from_bull

        us_dp = _load_us_data_prefetch()
        spx_df = yf.Ticker("^GSPC").history(period="1y", auto_adjust=False)
        ndx_df = yf.Ticker("^IXIC").history(period="1y", auto_adjust=False)
        vix_df = yf.Ticker("^VIX").history(period="1y", auto_adjust=False)

        regime_res = us_dp._compute_us_regime(spx_df, ndx_df, vix_df)
        idx_summary = regime_res.get("index_summary") or {}
        computed_regime = regime_res.get("market_regime")
        dist_days = idx_summary.get("distribution_days")
        effective_regime, dist_caution = buy_gate.effective_buy_regime(computed_regime, dist_days)
        rule = buy_gate.REGIME_RULES.get(effective_regime or "") or {}
        score_policy = entry_score_policy.evaluate_entry_score_policy(
            buy_score=0,
            llm_min_score=0,
            market_regime=computed_regime,
            pulse_state=None,
            decision=None,
            effective_regime=effective_regime,
            distribution_caution=dist_caution,
            rule_min_score=float(rule.get("min_score", 0)),
        )

        # Individual index distribution counts for transparency alongside dual-index production count
        def _to_bars(df: Any) -> list[Any]:
            if df is None or df.empty:
                return []
            return [
                SimpleNamespace(
                    date=str(ts)[:10],
                    close=float(r["Close"]),
                    volume=float(r["Volume"]),
                    high=float(r["High"]),
                    low=float(r["Low"]),
                    open=float(r["Open"]),
                )
                for ts, r in df.sort_index().iterrows()
            ]

        spx_dist = regime_policy.replay_distribution_days(_to_bars(spx_df))
        ndx_dist = regime_policy.replay_distribution_days(_to_bars(ndx_df))

        labels = us_dp.us_regime_labels_before()
        closes = getattr(labels, "index_closes", None)
        last_label = labels[-1] if labels else None

        sfb_flag = sideways_from_bull.sideways_from_bull(labels)
        ext_measure = deceptive_bull.extended_bull_measure()
        ext_gap_min = deceptive_bull.extended_bull_min_ma200_gap()
        ext_flag = (
            deceptive_bull.extended_bull_ma200(last_label, closes, ext_gap_min)
            if ext_measure == "ma200"
            else deceptive_bull.extended_bull(
                last_label, closes, deceptive_bull.EXTENDED_BULL_SESSIONS, deceptive_bull.extended_bull_min_return()
            )
        )
        index_vs_ma200 = deceptive_bull.index_ma200_gap(closes)
        index_ret_120d = deceptive_bull.index_return(closes)
        bear_rally_flag = deceptive_bull.bear_rally(last_label, closes)
        _, ma200_change_20 = deceptive_bull.long_bear_measures(closes)
        long_bear_flag = deceptive_bull.long_bear(closes)
        sustained_bear_flag = deceptive_bull.sustained_bear(closes)

        active_blocks: list[str] = []
        if sfb_flag is True and "US" in buy_gate.sideways_from_bull_markets():
            active_blocks.append("sideways_from_bull_first_buy")
        if ext_flag is True and "US" in buy_gate.extended_bull_markets():
            active_blocks.append("extended_bull_first_buy")
        if bear_rally_flag is True and "US" in buy_gate.bear_rally_markets():
            active_blocks.append("bear_rally_first_buy")
        if sustained_bear_flag is True and "US" in buy_gate.sustained_bear_markets():
            active_blocks.append("sustained_bear_buy")

        as_of_date = str(spx_df.sort_index().index[-1])[:10] if spx_df is not None and not spx_df.empty else None

        result: dict[str, Any] = {
            "available": True,
            "computed_at": datetime.now().isoformat(timespec="seconds"),
            "as_of_date": as_of_date,
            "computed_regime": computed_regime,
            "effective_regime": effective_regime,
            "regime_confidence": regime_res.get("regime_confidence"),
            "distribution_days": dist_days,
            "distribution_caution": dist_caution,
            "pulse_index_mode": regime_policy.us_pulse_index_mode(),
            "sp500_distribution_days": spx_dist,
            "nasdaq_distribution_days": ndx_dist,
            "sp500_current": idx_summary.get("sp500_current"),
            "sp500_20d_ma": idx_summary.get("sp500_20d_ma"),
            "sp500_50d_ma": idx_summary.get("sp500_50d_ma"),
            "sp500_200d_ma": idx_summary.get("sp500_200d_ma"),
            "sp500_4w_change_pct": idx_summary.get("sp500_4w_change_pct"),
            "vix_current": idx_summary.get("vix_current"),
            "vix_level": idx_summary.get("vix_level"),
            "rules": {
                "required_score_floor": int(score_policy["required_score"]),
                "rule_min_score": rule.get("min_score"),
                "rr_floor": rule.get("rr_floor"),
                "max_loss_pct": rule.get("max_loss_pct"),
                "min_momentum": rule.get("min_momentum"),
                "min_confirmation": rule.get("min_confirmation"),
            },
            "flags": {
                "sideways_from_bull": sfb_flag,
                "extended_bull": ext_flag,
                "extended_bull_measure": ext_measure,
                "extended_bull_min_ma200_gap": ext_gap_min,
                "index_vs_ma200": _round_opt(index_vs_ma200, 4),
                "index_return_120d": _round_opt(index_ret_120d, 4),
                "bear_rally": bear_rally_flag,
                "index_ma200_change_20": _round_opt(ma200_change_20, 4),
                "long_bear": long_bear_flag,
                "sustained_bear": sustained_bear_flag,
            },
            "active_blocks": active_blocks,
        }
        with _MARKET_GATE_LOCK:
            _MARKET_GATE_CACHE = (time.monotonic(), result)
        return dict(result)
    except Exception as exc:  # noqa: BLE001 - fail-open so /context stays available
        logger.warning("Failed to compute US market gate status: %s", exc)
        return {
            "available": False,
            "computed_at": datetime.now().isoformat(timespec="seconds"),
            "error": str(exc),
        }


def build_context(params: dict[str, list[str]]) -> dict[str, Any]:
    date_filter = (params.get("date") or [""])[0].strip()
    ticker_filter = (params.get("ticker") or [""])[0].strip().upper()
    decision_filter = (params.get("decision") or [""])[0].strip().upper()
    days = max(1, min(365, _safe_int((params.get("days") or ["14"])[0]) or 14))
    limit = max(1, min(500, _safe_int((params.get("limit") or ["100"])[0]) or 100))
    include_triggers = ((params.get("include_triggers") or ["true"])[0]).lower() not in {
        "0",
        "false",
        "no",
    }
    include_market_gate = ((params.get("include_market_gate") or ["true"])[0]).lower() not in {
        "0",
        "false",
        "no",
    }
    refresh_market_gate = ((params.get("refresh_market_gate") or ["false"])[0]).lower() in {
        "1",
        "true",
        "yes",
    }

    since_date = (datetime.now() - timedelta(days=days)).strftime("%Y-%m-%d")

    with _connect() as conn:
        account_key, account_name = _resolve_primary_account(conn)

        # 1. Candidates from us_analysis_performance_tracker
        clauses: list[str] = []
        args: list[Any] = []
        if date_filter:
            clauses.append("analysis_date = ?")
            args.append(date_filter)
        else:
            clauses.append("analysis_date >= ?")
            args.append(since_date)
        if ticker_filter:
            clauses.append("UPPER(ticker) = ?")
            args.append(ticker_filter)
        if decision_filter:
            clauses.append("UPPER(COALESCE(decision, '')) = ?")
            args.append(decision_filter)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        candidates = _rows_to_dicts(
            conn.execute(
                f"""
                SELECT * FROM us_analysis_performance_tracker
                {where_sql}
                ORDER BY analysis_date DESC, id DESC
                LIMIT ?
                """,
                (*args, limit),
            ).fetchall()
        )

        # 2. Current open holdings
        holdings_sql = "SELECT * FROM us_stock_holdings"
        holdings_args: list[Any] = []
        if ticker_filter:
            holdings_sql += " WHERE UPPER(ticker) = ?"
            holdings_args.append(ticker_filter)
        holdings_sql += " ORDER BY buy_date DESC, id DESC"
        holdings = _rows_to_dicts(conn.execute(holdings_sql, holdings_args).fetchall())

        # 3. Recent watchlist
        watch_clauses: list[str] = []
        watch_args: list[Any] = []
        if ticker_filter:
            watch_clauses.append("UPPER(ticker) = ?")
            watch_args.append(ticker_filter)
        watch_where = f"WHERE {' AND '.join(watch_clauses)}" if watch_clauses else ""
        watchlist = _rows_to_dicts(
            conn.execute(
                f"SELECT * FROM us_watchlist_history {watch_where} ORDER BY analyzed_date DESC, id DESC LIMIT ?",
                (*watch_args, limit),
            ).fetchall()
        )

        # 4. Recent closed trades
        hist_clauses: list[str] = []
        hist_args: list[Any] = []
        if ticker_filter:
            hist_clauses.append("UPPER(ticker) = ?")
            hist_args.append(ticker_filter)
        hist_where = f"WHERE {' AND '.join(hist_clauses)}" if hist_clauses else ""
        trading_history = _rows_to_dicts(
            conn.execute(
                f"SELECT * FROM us_trading_history {hist_where} ORDER BY sell_date DESC, id DESC LIMIT ?",
                (*hist_args, limit),
            ).fetchall()
        )

        # 5. Recent holding review decisions
        hd_clauses: list[str] = []
        hd_args: list[Any] = []
        if ticker_filter:
            hd_clauses.append("UPPER(ticker) = ?")
            hd_args.append(ticker_filter)
        hd_where = f"WHERE {' AND '.join(hd_clauses)}" if hd_clauses else ""
        holding_decisions = _rows_to_dicts(
            conn.execute(
                f"SELECT * FROM us_holding_decisions {hd_where} ORDER BY decision_date DESC, id DESC LIMIT ?",
                (*hd_args, min(limit, 50)),
            ).fetchall()
        )

        # Portfolio limit summary (across all open holdings)
        all_open = conn.execute("SELECT ticker, sector FROM us_stock_holdings").fetchall()
        sector_counts: dict[str, int] = {}
        held_tickers: list[str] = []
        for row in all_open:
            held_tickers.append(str(row["ticker"]).upper())
            sec = str(row["sector"] or "Unknown")
            sector_counts[sec] = sector_counts.get(sec, 0) + 1

    return {
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "filters": {
            "date": date_filter or None,
            "since_date": None if date_filter else since_date,
            "days": days,
            "ticker": ticker_filter or None,
            "decision": decision_filter or None,
            "limit": limit,
        },
        "account": {
            "account_key": account_key,
            "account_name": account_name,
        },
        "portfolio_limits": {
            "open_slots": len(all_open),
            "max_slots": MAX_SLOTS,
            "available_slots": max(0, MAX_SLOTS - len(all_open)),
            "max_same_sector": MAX_SAME_SECTOR,
            "sector_counts": sector_counts,
            "held_tickers": sorted(set(held_tickers)),
        },
        "market_gate": build_us_market_gate(force_refresh=refresh_market_gate) if include_market_gate else None,
        "latest_triggers": _load_latest_triggers() if include_triggers else None,
        "candidates": candidates,
        "holdings": holdings,
        "watchlist": watchlist,
        "trading_history": trading_history,
        "holding_decisions": holding_decisions,
    }


def _apply_single_decision(
    conn: sqlite3.Connection,
    item: dict[str, Any],
    account_key: str,
    account_name: str,
) -> dict[str, Any]:
    ticker = str(item.get("ticker") or "").strip().upper()
    if not ticker:
        raise ValueError("Missing required field: ticker")

    action = str(item.get("action") or item.get("decision") or "").strip().lower()
    if action in {"entry", "enter", "buy"}:
        action = "buy"
    elif action in {"watch", "hold", "monitor"}:
        action = "watch"
    elif action in {"skip", "no_entry", "reject", "pass"}:
        action = "skip"
    elif action in {"sell", "close", "exit"}:
        action = "sell"
    elif action in {"hold_review", "review"}:
        action = "hold_review"
    else:
        raise ValueError(
            f"Unsupported action '{action}' for {ticker}; expected buy|watch|skip|sell|hold_review"
        )

    now = datetime.now()
    now_iso = now.strftime("%Y-%m-%d %H:%M:%S")
    today_str = now.strftime("%Y-%m-%d")
    analysis_date = str(item.get("analysis_date") or today_str)[:10]

    company_name = str(item.get("company_name") or ticker)
    current_price = _safe_float(item.get("current_price") or item.get("price") or item.get("buy_price"))
    target_price = _safe_float(item.get("target_price"))
    stop_loss = _safe_float(item.get("stop_loss"))
    buy_score = _safe_int(item.get("buy_score"))
    min_score = _safe_int(item.get("min_score"))
    rr = _safe_float(item.get("risk_reward_ratio"))
    if rr is None and current_price and target_price and stop_loss and current_price > stop_loss:
        rr = round((target_price - current_price) / (current_price - stop_loss), 2)

    trigger_type = str(item.get("trigger_type") or "ai_analysis")
    trigger_mode = str(item.get("trigger_mode") or "manual")
    sector = str(item.get("sector") or "")
    skip_reason = str(item.get("skip_reason") or "")
    rationale = str(item.get("rationale") or skip_reason or "")
    scenario_str = _serialize_json_field(item.get("scenario"))
    predicted_direction = str(item.get("predicted_direction") or ("UP" if action == "buy" else "NEUTRAL"))

    result: dict[str, Any] = {"ticker": ticker, "action": action}

    if action in {"buy", "watch", "skip"}:
        tracker_decision = "BUY" if action == "buy" else ("WATCH" if action == "watch" else "SKIP")
        watchlist_decision = "entry" if action == "buy" else ("watch" if action == "watch" else "no_entry")
        was_traded = 1 if action == "buy" else 0

        # If action == "buy", check portfolio constraints before inserting holding
        holding_id: int | None = None
        if action == "buy":
            if current_price is None or current_price <= 0:
                raise ValueError(f"buy action for {ticker} requires a positive current_price/buy_price")

            existing_holding = conn.execute(
                "SELECT id FROM us_stock_holdings WHERE account_key = ? AND UPPER(ticker) = ? LIMIT 1",
                (account_key, ticker),
            ).fetchone()
            allow_pyramid = bool(item.get("allow_pyramid", False))
            if existing_holding and not allow_pyramid:
                raise ValueError(
                    f"{ticker} is already in us_stock_holdings (id={existing_holding['id']}); pass allow_pyramid=true to add"
                )

            open_count = conn.execute(
                "SELECT COUNT(*) AS c FROM us_stock_holdings WHERE account_key = ?",
                (account_key,),
            ).fetchone()["c"]
            force_limits = bool(item.get("ignore_limits", False))
            if not force_limits and open_count >= MAX_SLOTS:
                raise ValueError(f"Portfolio slot limit reached ({open_count}/{MAX_SLOTS})")
            if not force_limits and sector:
                sec_count = conn.execute(
                    "SELECT COUNT(*) AS c FROM us_stock_holdings WHERE account_key = ? AND sector = ?",
                    (account_key, sector),
                ).fetchone()["c"]
                if sec_count >= MAX_SAME_SECTOR:
                    raise ValueError(f"Sector limit reached for {sector} ({sec_count}/{MAX_SAME_SECTOR})")

            cur = conn.execute(
                """
                INSERT INTO us_stock_holdings (
                    account_key, account_name, ticker, company_name,
                    buy_price, buy_date, current_price, last_updated,
                    scenario, target_price, stop_loss,
                    trigger_type, trigger_mode, sector
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    account_key,
                    account_name,
                    ticker,
                    company_name,
                    round(current_price, 4),
                    str(item.get("buy_date") or today_str),
                    round(current_price, 4),
                    now_iso,
                    scenario_str,
                    target_price,
                    stop_loss,
                    trigger_type,
                    trigger_mode,
                    sector,
                ),
            )
            holding_id = cur.lastrowid
            result["holding_id"] = holding_id

        # Update all matching tracker rows for (ticker, analysis_date) so same-day
        # morning/afternoon duplicates stay in sync, else insert a new row.
        existing_trackers = conn.execute(
            """
            SELECT id, company_name, analysis_price, trigger_type, trigger_mode, sector
            FROM us_analysis_performance_tracker
            WHERE UPPER(ticker) = ? AND analysis_date = ?
            ORDER BY id DESC
            """,
            (ticker, analysis_date),
        ).fetchall()

        if existing_trackers:
            newest_tracker = existing_trackers[0]
            company_name = company_name if company_name != ticker else (newest_tracker["company_name"] or ticker)
            trigger_type = item.get("trigger_type") or newest_tracker["trigger_type"] or trigger_type
            trigger_mode = item.get("trigger_mode") or newest_tracker["trigger_mode"] or trigger_mode
            sector = sector or newest_tracker["sector"] or ""
            updated_ids: list[int] = []
            for row in existing_trackers:
                conn.execute(
                    """
                    UPDATE us_analysis_performance_tracker
                    SET predicted_direction = COALESCE(?, predicted_direction),
                        target_price = COALESCE(?, target_price),
                        stop_loss = COALESCE(?, stop_loss),
                        buy_score = COALESCE(?, buy_score),
                        decision = ?,
                        skip_reason = ?,
                        risk_reward_ratio = COALESCE(?, risk_reward_ratio),
                        was_traded = CASE WHEN ? = 1 THEN 1 ELSE was_traded END,
                        sector = COALESCE(NULLIF(?, ''), sector),
                        last_updated = ?
                    WHERE id = ?
                    """,
                    (
                        predicted_direction,
                        target_price,
                        stop_loss,
                        buy_score,
                        tracker_decision,
                        skip_reason or None,
                        rr,
                        was_traded,
                        sector,
                        now_iso,
                        row["id"],
                    ),
                )
                updated_ids.append(int(row["id"]))
            result["tracker_id"] = updated_ids[0]
            if len(updated_ids) > 1:
                result["tracker_ids"] = updated_ids
            result["tracker_status"] = "updated"
        elif current_price and current_price > 0:
            decision_id = str(item.get("decision_id") or f"ai-{analysis_date}-{ticker}-{action}")
            cur = conn.execute(
                """
                INSERT INTO us_analysis_performance_tracker (
                    decision_id, ticker, company_name, analysis_date, analysis_price,
                    predicted_direction, target_price, stop_loss, buy_score,
                    decision, skip_reason, risk_reward_ratio,
                    tracking_status, was_traded, trigger_type, trigger_mode,
                    sector, created_at, last_updated
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    decision_id,
                    ticker,
                    company_name,
                    analysis_date,
                    round(current_price, 4),
                    predicted_direction,
                    target_price,
                    stop_loss,
                    buy_score,
                    tracker_decision,
                    skip_reason or None,
                    rr,
                    "pending",
                    was_traded,
                    trigger_type,
                    trigger_mode,
                    sector,
                    now_iso,
                    now_iso,
                ),
            )
            result["tracker_id"] = cur.lastrowid
            result["tracker_status"] = "inserted"

        # Only actionable WATCH candidates belong in us_watchlist_history (1 row per ticker).
        # SKIP (invalidated/rejected) and BUY (now an open holding) remove stale watchlist rows
        # while preserving full history in us_analysis_performance_tracker.
        if action in {"skip", "buy"}:
            del_cur = conn.execute(
                "DELETE FROM us_watchlist_history WHERE UPPER(ticker) = ?",
                (ticker,),
            )
            if del_cur.rowcount:
                result["watchlist_removed"] = del_cur.rowcount
        elif action == "watch":
            existing_watches = conn.execute(
                """
                SELECT id FROM us_watchlist_history
                WHERE UPPER(ticker) = ?
                ORDER BY substr(COALESCE(analyzed_date, ''), 1, 10) DESC, id DESC
                """,
                (ticker,),
            ).fetchall()
            if existing_watches:
                keep_id = existing_watches[0]["id"]
                conn.execute(
                    """
                    UPDATE us_watchlist_history
                    SET company_name = ?, analyzed_date = ?, buy_score = ?, min_score = ?,
                        decision = ?, skip_reason = ?, scenario = ?,
                        trigger_type = ?, trigger_mode = ?, sector = ?,
                        market_cap = COALESCE(?, market_cap),
                        current_price = COALESCE(?, current_price),
                        target_price = COALESCE(?, target_price),
                        stop_loss = COALESCE(?, stop_loss),
                        investment_period = ?, portfolio_analysis = ?,
                        valuation_analysis = ?, sector_outlook = ?,
                        market_condition = ?, rationale = ?,
                        risk_reward_ratio = COALESCE(?, risk_reward_ratio),
                        was_traded = ?
                    WHERE id = ?
                    """,
                    (
                        company_name,
                        analysis_date,
                        buy_score,
                        min_score,
                        watchlist_decision,
                        skip_reason or None,
                        scenario_str,
                        trigger_type,
                        trigger_mode,
                        sector,
                        _safe_float(item.get("market_cap")),
                        current_price,
                        target_price,
                        stop_loss,
                        str(item.get("investment_period") or "medium"),
                        str(item.get("portfolio_analysis") or ""),
                        str(item.get("valuation_analysis") or ""),
                        str(item.get("sector_outlook") or ""),
                        str(item.get("market_condition") or ""),
                        rationale,
                        rr,
                        was_traded,
                        keep_id,
                    ),
                )
                if len(existing_watches) > 1:
                    conn.execute(
                        "DELETE FROM us_watchlist_history WHERE UPPER(ticker) = ? AND id != ?",
                        (ticker, keep_id),
                    )
                result["watchlist_id"] = keep_id
                result["watchlist_status"] = "updated"
            else:
                cur = conn.execute(
                    """
                    INSERT INTO us_watchlist_history (
                        ticker, company_name, analyzed_date, buy_score, min_score,
                        decision, skip_reason, scenario, trigger_type, trigger_mode,
                        sector, market_cap, current_price, target_price, stop_loss,
                        investment_period, portfolio_analysis, valuation_analysis,
                        sector_outlook, market_condition, rationale, risk_reward_ratio,
                        was_traded
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        ticker,
                        company_name,
                        analysis_date,
                        buy_score,
                        min_score,
                        watchlist_decision,
                        skip_reason or None,
                        scenario_str,
                        trigger_type,
                        trigger_mode,
                        sector,
                        _safe_float(item.get("market_cap")),
                        current_price,
                        target_price,
                        stop_loss,
                        str(item.get("investment_period") or "medium"),
                        str(item.get("portfolio_analysis") or ""),
                        str(item.get("valuation_analysis") or ""),
                        str(item.get("sector_outlook") or ""),
                        str(item.get("market_condition") or ""),
                        rationale,
                        rr,
                        was_traded,
                    ),
                )
                result["watchlist_id"] = cur.lastrowid
                result["watchlist_status"] = "inserted"
        return result

    if action == "sell":
        sell_price = _safe_float(item.get("sell_price") or item.get("current_price") or item.get("price"))
        if sell_price is None or sell_price <= 0:
            raise ValueError(f"sell action for {ticker} requires a positive sell_price/current_price")

        holding_id_param = _safe_int(item.get("holding_id"))
        if holding_id_param is not None:
            holding = conn.execute(
                "SELECT * FROM us_stock_holdings WHERE id = ?",
                (holding_id_param,),
            ).fetchone()
        else:
            holding = conn.execute(
                "SELECT * FROM us_stock_holdings WHERE UPPER(ticker) = ? ORDER BY id ASC LIMIT 1",
                (ticker,),
            ).fetchone()
        if not holding:
            raise ValueError(f"No open holding found in us_stock_holdings for {ticker}")

        buy_price = float(holding["buy_price"] or 0)
        profit_rate = round(((sell_price - buy_price) / buy_price) * 100.0, 2) if buy_price > 0 else 0.0
        try:
            buy_dt = datetime.strptime(str(holding["buy_date"])[:10], "%Y-%m-%d")
            holding_days = max(0, (now - buy_dt).days)
        except Exception:
            holding_days = 0

        exit_kind = str(item.get("exit_kind") or "ai")
        sell_date = str(item.get("sell_date") or today_str)[:10]

        cur = conn.execute(
            """
            INSERT INTO us_trading_history (
                account_key, account_name, ticker, company_name,
                buy_price, buy_date, sell_price, sell_date,
                profit_rate, holding_days, scenario,
                trigger_type, trigger_mode, sector, exit_kind
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                holding["account_key"],
                holding["account_name"],
                ticker,
                holding["company_name"],
                buy_price,
                holding["buy_date"],
                round(sell_price, 4),
                sell_date,
                profit_rate,
                holding_days,
                scenario_str or holding["scenario"],
                holding["trigger_type"],
                holding["trigger_mode"],
                holding["sector"],
                exit_kind,
            ),
        )
        conn.execute("DELETE FROM us_stock_holdings WHERE id = ?", (holding["id"],))
        result.update(
            {
                "closed_holding_id": holding["id"],
                "history_id": cur.lastrowid,
                "profit_rate": profit_rate,
                "holding_days": holding_days,
                "exit_kind": exit_kind,
            }
        )
        return result

    # action == "hold_review"
    if current_price is None or current_price <= 0:
        raise ValueError(f"hold_review for {ticker} requires a positive current_price")

    should_sell = 1 if bool(item.get("should_sell", False)) else 0
    adj_needed = 1 if bool(item.get("portfolio_adjustment_needed", False)) else 0
    new_target = _safe_float(item.get("new_target_price"))
    new_stop = _safe_float(item.get("new_stop_loss"))

    cur = conn.execute(
        """
        INSERT INTO us_holding_decisions (
            account_key, account_name, ticker, decision_date, decision_time,
            current_price, should_sell, sell_reason, confidence,
            technical_trend, volume_analysis, market_condition_impact, time_factor,
            portfolio_adjustment_needed, adjustment_reason,
            new_target_price, new_stop_loss, adjustment_urgency,
            full_json_data
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            account_key,
            account_name,
            ticker,
            today_str,
            now.strftime("%H:%M:%S"),
            round(current_price, 4),
            should_sell,
            str(item.get("sell_reason") or ""),
            _safe_int(item.get("confidence")),
            str(item.get("technical_trend") or ""),
            str(item.get("volume_analysis") or ""),
            str(item.get("market_condition_impact") or ""),
            str(item.get("time_factor") or ""),
            adj_needed,
            str(item.get("adjustment_reason") or ""),
            new_target,
            new_stop,
            str(item.get("adjustment_urgency") or ""),
            json.dumps(item, ensure_ascii=False),
        ),
    )
    result["holding_decision_id"] = cur.lastrowid

    if adj_needed and (new_target is not None or new_stop is not None):
        holding = conn.execute(
            "SELECT id, target_price, stop_loss FROM us_stock_holdings WHERE UPPER(ticker) = ? ORDER BY id DESC LIMIT 1",
            (ticker,),
        ).fetchone()
        if holding:
            conn.execute(
                """
                UPDATE us_stock_holdings
                SET target_price = COALESCE(?, target_price),
                    stop_loss = COALESCE(?, stop_loss),
                    current_price = ?,
                    last_updated = ?
                WHERE id = ?
                """,
                (new_target, new_stop, round(current_price, 4), now_iso, holding["id"]),
            )
            conn.execute(
                """
                INSERT INTO us_portfolio_adjustment_log (
                    account_key, ticker, adjusted_at,
                    old_target_price, new_target_price,
                    old_stop_loss, new_stop_loss,
                    adjustment_reason, urgency
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    account_key,
                    ticker,
                    now_iso,
                    holding["target_price"],
                    new_target if new_target is not None else holding["target_price"],
                    holding["stop_loss"],
                    new_stop if new_stop is not None else holding["stop_loss"],
                    str(item.get("adjustment_reason") or ""),
                    str(item.get("adjustment_urgency") or ""),
                ),
            )
            result["adjusted_holding_id"] = holding["id"]

    return result


def handle_post_decisions(payload: Any, trigger_export: bool = True) -> dict[str, Any]:
    if isinstance(payload, dict) and "decisions" in payload:
        items = payload["decisions"]
        if "export" in payload:
            trigger_export = bool(payload["export"])
    elif isinstance(payload, list):
        items = payload
    elif isinstance(payload, dict):
        items = [payload]
    else:
        raise ValueError("Request body must be a JSON object, list, or {decisions: [...]}")

    if not isinstance(items, list) or not items:
        raise ValueError("decisions must be a non-empty list")

    with _WRITE_LOCK:
        run_us_daily.ensure_database_initialized()
        results: list[dict[str, Any]] = []
        with _connect() as conn:
            account_key, account_name = _resolve_primary_account(conn)
            for item in items:
                if not isinstance(item, dict):
                    raise ValueError("Each decision entry must be a JSON object")
                results.append(_apply_single_decision(conn, item, account_key, account_name))
            conn.commit()

        exported = False
        export_error: str | None = None
        if trigger_export:
            try:
                run_us_daily.export_dashboard_json()
                exported = True
            except Exception as exc:
                logger.warning("Dashboard JSON re-export after write failed: %s", exc)
                export_error = str(exc)

    return {
        "ok": True,
        "processed": len(results),
        "results": results,
        "dashboard_exported": exported,
        "export_error": export_error,
    }


def handle_prune_watchlist(trigger_export: bool = True) -> dict[str, Any]:
    """Prune rejected, held, superseded (latest tracker SKIP/BUY), and duplicate rows from us_watchlist_history,
    and sync any orphaned same-day technical_scan_only tracker duplicates."""
    with _WRITE_LOCK:
        run_us_daily.ensure_database_initialized()
        with _connect() as conn:
            deleted = 0
            # 1. Explicit rejected rows
            deleted += conn.execute(
                "DELETE FROM us_watchlist_history WHERE LOWER(COALESCE(decision, '')) IN ('no_entry', 'skip', 'reject')"
            ).rowcount
            # 2. Tickers currently open in us_stock_holdings
            deleted += conn.execute(
                "DELETE FROM us_watchlist_history WHERE UPPER(ticker) IN (SELECT UPPER(ticker) FROM us_stock_holdings)"
            ).rowcount
            # 3. Tickers whose latest evaluated tracker row is SKIP or BUY (not WATCH)
            deleted += conn.execute(
                """
                DELETE FROM us_watchlist_history
                WHERE UPPER(ticker) IN (
                    SELECT UPPER(t.ticker)
                    FROM us_analysis_performance_tracker t
                    INNER JOIN (
                        SELECT UPPER(ticker) AS ut, MAX(id) AS max_id
                        FROM us_analysis_performance_tracker
                        WHERE COALESCE(skip_reason, '') != 'technical_scan_only'
                        GROUP BY UPPER(ticker)
                    ) latest ON t.id = latest.max_id
                    WHERE UPPER(COALESCE(t.decision, '')) IN ('SKIP', 'BUY', 'NO_ENTRY', 'ENTRY')
                )
                """
            ).rowcount
            # 4. Deduplicate remaining watchlist rows (keep only the newest analyzed_date, tie-broken by id)
            deleted += conn.execute(
                """
                DELETE FROM us_watchlist_history
                WHERE id NOT IN (
                    SELECT keep_id FROM (
                        SELECT id AS keep_id,
                               ROW_NUMBER() OVER (
                                   PARTITION BY UPPER(ticker)
                                   ORDER BY substr(COALESCE(analyzed_date, ''), 1, 10) DESC, id DESC
                               ) AS rn
                        FROM us_watchlist_history
                    ) WHERE rn = 1
                )
                """
            ).rowcount
            # 5. Sync orphaned same-day technical_scan_only tracker duplicates from their evaluated sibling
            synced_dups = conn.execute(
                """
                UPDATE us_analysis_performance_tracker
                SET decision = (
                        SELECT s.decision FROM us_analysis_performance_tracker s
                        WHERE UPPER(s.ticker) = UPPER(us_analysis_performance_tracker.ticker)
                          AND s.analysis_date = us_analysis_performance_tracker.analysis_date
                          AND COALESCE(s.skip_reason, '') != 'technical_scan_only'
                        ORDER BY s.id DESC LIMIT 1
                    ),
                    buy_score = COALESCE((
                        SELECT s.buy_score FROM us_analysis_performance_tracker s
                        WHERE UPPER(s.ticker) = UPPER(us_analysis_performance_tracker.ticker)
                          AND s.analysis_date = us_analysis_performance_tracker.analysis_date
                          AND COALESCE(s.skip_reason, '') != 'technical_scan_only'
                        ORDER BY s.id DESC LIMIT 1
                    ), buy_score),
                    skip_reason = (
                        SELECT s.skip_reason FROM us_analysis_performance_tracker s
                        WHERE UPPER(s.ticker) = UPPER(us_analysis_performance_tracker.ticker)
                          AND s.analysis_date = us_analysis_performance_tracker.analysis_date
                          AND COALESCE(s.skip_reason, '') != 'technical_scan_only'
                        ORDER BY s.id DESC LIMIT 1
                    ),
                    last_updated = ?
                WHERE COALESCE(skip_reason, '') = 'technical_scan_only'
                  AND EXISTS (
                      SELECT 1 FROM us_analysis_performance_tracker s
                      WHERE UPPER(s.ticker) = UPPER(us_analysis_performance_tracker.ticker)
                        AND s.analysis_date = us_analysis_performance_tracker.analysis_date
                        AND COALESCE(s.skip_reason, '') != 'technical_scan_only'
                  )
                """,
                (datetime.now().strftime("%Y-%m-%d %H:%M:%S"),),
            ).rowcount
            remaining = conn.execute("SELECT COUNT(*) AS c FROM us_watchlist_history").fetchone()["c"]
            conn.commit()

        exported = False
        export_error: str | None = None
        if trigger_export:
            try:
                run_us_daily.export_dashboard_json()
                exported = True
            except Exception as exc:
                logger.warning("Dashboard JSON re-export after watchlist prune failed: %s", exc)
                export_error = str(exc)

    return {
        "ok": True,
        "deleted": deleted,
        "synced_tracker_duplicates": synced_dups,
        "remaining_watchlist": remaining,
        "dashboard_exported": exported,
        "export_error": export_error,
    }


def get_analyze_status() -> dict[str, Any]:
    with _ANALYSIS_STATUS_LOCK:
        return dict(_ANALYSIS_STATUS)


def start_background_analysis(payload: dict[str, Any]) -> tuple[bool, dict[str, Any]]:
    mode = str(payload.get("mode") or "both").strip().lower()
    if mode not in {"analyze", "review-holdings", "both"}:
        raise ValueError("mode must be one of: analyze, review-holdings, both")

    ticker = str(payload.get("ticker") or "").strip().upper() or None
    date_val = str(payload.get("date") or "").strip() or None
    max_candidates = _safe_int(payload.get("max_candidates"))
    depth = str(payload.get("depth") or "").strip().lower() or None
    if depth is not None and depth not in {"compact", "full"}:
        raise ValueError("depth must be 'compact' or 'full'")
    dry_run = bool(payload.get("dry_run", False))
    force = bool(payload.get("force", False))

    with _ANALYSIS_STATUS_LOCK:
        if _ANALYSIS_STATUS["running"]:
            return False, {"ok": False, "error": "Analysis job already running", "status": dict(_ANALYSIS_STATUS)}
        started_at = datetime.now().isoformat(timespec="seconds")
        _ANALYSIS_STATUS.update(
            {
                "running": True,
                "last_started_at": started_at,
                "last_finished_at": None,
                "last_mode": mode,
                "last_result": None,
                "last_error": None,
            }
        )

    def _worker() -> None:
        result_bundle: dict[str, Any] = {}
        err_msg: str | None = None
        try:
            with run_us_daily._analysis_lock(non_blocking=True) as acquired:
                if not acquired:
                    raise RuntimeError("Analysis file lock is currently held by another process")
                run_us_daily.ensure_database_initialized()
                import agy_analyzer  # noqa: PLC0415

                if mode in {"analyze", "both"}:
                    result_bundle["analyze"] = agy_analyzer.analyze_candidates(
                        date=date_val,
                        ticker=ticker,
                        max_candidates=max_candidates,
                        depth=depth,
                        dry_run=dry_run,
                        force=force,
                    )
                if mode in {"review-holdings", "both"}:
                    result_bundle["review_holdings"] = agy_analyzer.review_holdings(
                        ticker=ticker,
                        dry_run=dry_run,
                        force=force,
                    )
        except Exception as exc:  # noqa: BLE001
            logger.exception("Background agy analysis failed")
            err_msg = str(exc)
        finally:
            with _ANALYSIS_STATUS_LOCK:
                _ANALYSIS_STATUS.update(
                    {
                        "running": False,
                        "last_finished_at": datetime.now().isoformat(timespec="seconds"),
                        "last_result": result_bundle if err_msg is None else None,
                        "last_error": err_msg,
                    }
                )

    thread = threading.Thread(target=_worker, name="agy-analysis-bg", daemon=True)
    thread.start()
    return True, {"ok": True, "started": True, "mode": mode, "status": get_analyze_status()}


class AgentAPIHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        logger.info("%s - %s", self.address_string(), format % args)

    def _send_json(self, status: int, body: dict[str, Any]) -> None:
        raw = json.dumps(body, ensure_ascii=False, default=str).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self) -> Any:
        length_str = self.headers.get("Content-Length") or "0"
        try:
            length = int(length_str)
        except ValueError as exc:
            raise ValueError("Invalid Content-Length header") from exc
        if length > MAX_BODY_BYTES:
            raise ValueError(f"Payload too large (max {MAX_BODY_BYTES} bytes)")
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            return json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON body: {exc}") from exc

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        route = parsed.path.rstrip("/") or "/"
        params = parse_qs(parsed.query)

        try:
            if route == "/health":
                self._send_json(HTTPStatus.OK, build_health())
                return
            if route == "/context":
                self._send_json(HTTPStatus.OK, build_context(params))
                return
            if route == "/analyze/status":
                self._send_json(HTTPStatus.OK, get_analyze_status())
                return
            self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown endpoint: {route}"})
        except Exception as exc:
            logger.exception("GET %s failed", route)
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        route = parsed.path.rstrip("/") or "/"
        params = parse_qs(parsed.query)

        try:
            if route == "/decisions":
                payload = self._read_json_body()
                export_param = (params.get("export") or ["true"])[0].lower()
                trigger_export = export_param not in {"0", "false", "no"}
                res = handle_post_decisions(payload, trigger_export=trigger_export)
                self._send_json(HTTPStatus.OK, res)
                return

            if route == "/export":
                with _WRITE_LOCK:
                    run_us_daily.export_dashboard_json()
                self._send_json(
                    HTTPStatus.OK,
                    {"ok": True, "exported_at": datetime.now().isoformat(timespec="seconds")},
                )
                return

            if route == "/watchlist/prune":
                export_param = (params.get("export") or ["true"])[0].lower()
                trigger_export = export_param not in {"0", "false", "no"}
                res = handle_prune_watchlist(trigger_export=trigger_export)
                self._send_json(HTTPStatus.OK, res)
                return

            if route == "/analyze":
                payload = self._read_json_body()
                if not isinstance(payload, dict):
                    raise ValueError("Request body must be a JSON object")
                started, res = start_background_analysis(payload)
                self._send_json(HTTPStatus.ACCEPTED if started else HTTPStatus.CONFLICT, res)
                return

            self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown endpoint: {route}"})
        except ValueError as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
        except Exception as exc:
            logger.exception("POST %s failed", route)
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})


def main() -> int:
    host = os.environ.get("PRISM_AGENT_API_HOST", "0.0.0.0")
    port = int(os.environ.get("PRISM_AGENT_API_PORT", "8787"))
    run_us_daily.ensure_database_initialized()
    server = ThreadingHTTPServer((host, port), AgentAPIHandler)
    logger.info("PRISM internal Agent API listening on http://%s:%d (db=%s)", host, port, _db_path())
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        logger.info("Shutting down Agent API.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
