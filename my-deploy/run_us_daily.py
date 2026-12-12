#!/usr/bin/env python3
"""
LLM-free US PRISM daily runner for self-hosted Coolify deployments.

Keeps upstream PRISM files completely untouched while orchestrating:
  - SQLite schema initialization (root + US tables)
  - US morning / afternoon trigger scans (prism-us/us_trigger_batch.py)
  - Automatic logging of trigger hits into us_analysis_performance_tracker
  - Live price refreshes for us_stock_holdings & us_watchlist_history
  - Automatic paper-position closes in SQLite when stop_loss or target_price is hit
  - 7D / 14D / 30D outcome tracking (prism-us/us_performance_tracker_batch.py)
  - Atomic dashboard JSON publishing into DASHBOARD_DATA_DIR
  - Safe online SQLite hot backups

Usage:
  python3 my-deploy/run_us_daily.py --mode init
  python3 my-deploy/run_us_daily.py --mode morning
  python3 my-deploy/run_us_daily.py --mode exits
  python3 my-deploy/run_us_daily.py --mode afternoon
  python3 my-deploy/run_us_daily.py --mode tracker
  python3 my-deploy/run_us_daily.py --mode export
  python3 my-deploy/run_us_daily.py --mode backup
"""

from __future__ import annotations

import argparse
import contextlib
import importlib.util
import json
import logging
import os
import shutil
import sqlite3
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Iterator

try:
    import fcntl
except ImportError:  # Windows host fallback
    fcntl = None  # type: ignore[assignment]

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DB_PATH = Path(os.environ.get("PRISM_DB_PATH", str(PROJECT_ROOT / "stock_tracking_db.sqlite")))
TRIGGER_OUTPUT_PATH = Path(
    os.environ.get("PRISM_US_TRIGGER_OUTPUT", str(PROJECT_ROOT / "trigger_results_us.json"))
)
DASHBOARD_DATA_DIR = Path(
    os.environ.get("DASHBOARD_DATA_DIR", str(PROJECT_ROOT / "my-dashboard" / "public"))
)
BACKUP_DIR = Path(os.environ.get("PRISM_BACKUP_DIR", str(PROJECT_ROOT / "backups")))
AUTO_CLOSE_ENABLED = os.environ.get("AUTO_CLOSE_PAPER_POSITIONS", "true").lower() in {
    "1",
    "true",
    "yes",
    "on",
}
# O'Neil default (Option A): auto-close intraday on hard stop-loss only; leave target hits for AI/EOD review.
AUTO_CLOSE_ON_TARGET = os.environ.get("AUTO_CLOSE_ON_TARGET", "false").lower() in {
    "1",
    "true",
    "yes",
    "on",
}
LOCK_PATH = Path(os.environ.get("PRISM_RUN_LOCK_PATH", str(DB_PATH.parent / ".run_us_daily.lock")))


@contextlib.contextmanager
def _run_lock(non_blocking: bool = False) -> Iterator[bool]:
    """Serialize concurrent cron invocations on Linux/Docker so SQLite writes never collide."""
    if fcntl is None:
        yield True
        return
    LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    with LOCK_PATH.open("a+", encoding="utf-8") as handle:
        flags = fcntl.LOCK_EX | (fcntl.LOCK_NB if non_blocking else 0)
        try:
            fcntl.flock(handle.fileno(), flags)
        except BlockingIOError:
            yield False
            return
        try:
            yield True
        finally:
            try:
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
            except OSError:
                pass

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("prism.us_daily")


def _subproc_env() -> dict[str, str]:
    env = os.environ.copy()
    env.setdefault("PRISM_US_MARKET_DATA_SOURCES", "yfinance")
    env.setdefault("US_SCREENING_UNIVERSE", "major_indices")
    env["PYTHONUTF8"] = "1"
    env["PYTHONUNBUFFERED"] = "1"
    return env


def _run_py(script_rel: str, args: list[str] | None = None) -> int:
    cmd = [sys.executable, str(PROJECT_ROOT / script_rel), *(args or [])]
    logger.info("Running: %s", " ".join(cmd))
    proc = subprocess.run(cmd, cwd=str(PROJECT_ROOT), env=_subproc_env())
    if proc.returncode != 0:
        logger.warning("Command exited with code %d: %s", proc.returncode, script_rel)
    return proc.returncode


def _is_us_market_day() -> bool:
    try:
        import pandas_market_calendars as mcal

        today = datetime.now().strftime("%Y-%m-%d")
        nyse = mcal.get_calendar("NYSE")
        sched = nyse.schedule(start_date=today, end_date=today)
        return not sched.empty
    except Exception as exc:
        logger.warning("Market calendar check failed (%s); assuming market day.", exc)
        return datetime.now().weekday() < 5


def _load_schema_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, str(path))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Could not load module from {path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def ensure_database_initialized() -> None:
    """Create all PRISM root + US tables if missing (idempotent)."""
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    logger.info("Ensuring SQLite schemas exist at %s", DB_PATH)

    root_schema = _load_schema_module("prism_root_db_schema", PROJECT_ROOT / "tracking" / "db_schema.py")
    with sqlite3.connect(str(DB_PATH)) as conn:
        cur = conn.cursor()
        if hasattr(root_schema, "create_all_tables"):
            root_schema.create_all_tables(cur, conn)
        if hasattr(root_schema, "create_indexes"):
            root_schema.create_indexes(cur, conn)
        # Ensure market_condition exists (referenced by some dashboard utilities)
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS market_condition (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                date TEXT UNIQUE,
                kospi_index REAL,
                kosdaq_index REAL,
                spx_index REAL,
                nasdaq_index REAL,
                market_sentiment TEXT,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.commit()

    us_schema = _load_schema_module("prism_us_db_schema", PROJECT_ROOT / "prism-us" / "tracking" / "db_schema.py")
    if hasattr(us_schema, "initialize_us_database"):
        us_schema.initialize_us_database(str(DB_PATH))


def _fetch_latest_prices(tickers: list[str]) -> dict[str, dict[str, float]]:
    """Fetch latest close, intraday high, and intraday low for US tickers via yfinance."""
    unique = sorted({t.strip().upper() for t in tickers if t and t.strip()})
    if not unique:
        return {}

    import yfinance as yf

    prices: dict[str, dict[str, float]] = {}
    for ticker in unique:
        try:
            hist = yf.Ticker(ticker).history(period="5d", auto_adjust=False)
            if hist is None or hist.empty:
                continue
            last = hist.iloc[-1]
            close_val = float(last["Close"])
            if close_val <= 0:
                continue
            prices[ticker] = {
                "close": round(close_val, 4),
                "high": round(float(last["High"]), 4),
                "low": round(float(last["Low"]), 4),
            }
        except Exception as exc:
            logger.warning("Price fetch failed for %s: %s", ticker, exc)
    return prices


def ingest_trigger_candidates(mode: str, dry_run: bool = False) -> int:
    """
    Record candidates from trigger_results_us.json into us_analysis_performance_tracker
    so 7D/14D/30D Trigger Performance & Reliability insights populate without an LLM.
    """
    if not TRIGGER_OUTPUT_PATH.exists():
        logger.warning("Trigger output not found at %s", TRIGGER_OUTPUT_PATH)
        return 0

    try:
        payload = json.loads(TRIGGER_OUTPUT_PATH.read_text(encoding="utf-8"))
    except Exception as exc:
        logger.error("Failed to parse %s: %s", TRIGGER_OUTPUT_PATH, exc)
        return 0

    meta = payload.get("metadata") or {}
    trade_date_raw = str(meta.get("trade_date") or datetime.now().strftime("%Y%m%d"))
    if len(trade_date_raw) == 8 and trade_date_raw.isdigit():
        analysis_date = f"{trade_date_raw[:4]}-{trade_date_raw[4:6]}-{trade_date_raw[6:8]}"
    else:
        analysis_date = datetime.now().strftime("%Y-%m-%d")

    now_iso = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    inserted = 0

    with sqlite3.connect(str(DB_PATH)) as conn:
        cur = conn.cursor()
        for trigger_type, entries in payload.items():
            if trigger_type == "metadata" or not isinstance(entries, list):
                continue
            for item in entries:
                if not isinstance(item, dict):
                    continue
                ticker = str(item.get("ticker") or "").strip().upper()
                price = item.get("current_price")
                if not ticker or price is None or float(price) <= 0:
                    continue

                exists = cur.execute(
                    """
                    SELECT 1 FROM us_analysis_performance_tracker
                    WHERE ticker = ? AND analysis_date = ? AND trigger_type = ?
                    LIMIT 1
                    """,
                    (ticker, analysis_date, trigger_type),
                ).fetchone()
                if exists:
                    continue

                company_name = str(item.get("name") or ticker)
                target_price = item.get("target_price")
                stop_loss = item.get("stop_loss_price")
                rr = item.get("risk_reward_ratio")
                decision_id = f"auto-{analysis_date}-{ticker}-{trigger_type[:20]}"

                if dry_run:
                    logger.info(
                        "[DRY-RUN] Would log trigger hit: %s (%s) @ $%.2f [%s]",
                        ticker,
                        company_name,
                        float(price),
                        trigger_type,
                    )
                    inserted += 1
                    continue

                cur.execute(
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
                        round(float(price), 4),
                        "UP",
                        float(target_price) if target_price else None,
                        float(stop_loss) if stop_loss else None,
                        None,
                        "WATCH",
                        "technical_scan_only",
                        float(rr) if rr else None,
                        "pending",
                        0,
                        trigger_type,
                        mode,
                        str(item.get("sector") or ""),
                        now_iso,
                        now_iso,
                    ),
                )
                inserted += 1

        if not dry_run:
            conn.commit()

    logger.info("Ingested %d new trigger candidate(s) for %s.", inserted, analysis_date)
    return inserted


def refresh_prices_and_auto_close(dry_run: bool = False) -> dict[str, int]:
    """
    Update current_price on open paper holdings & watchlist items.
    If AUTO_CLOSE_PAPER_POSITIONS is enabled, automatically close any holding whose
    latest price reaches or breaches its stop_loss or target_price.
    """
    now_iso = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    today_str = datetime.now().strftime("%Y-%m-%d")

    with sqlite3.connect(str(DB_PATH)) as conn:
        conn.row_factory = sqlite3.Row
        holdings = conn.execute("SELECT * FROM us_stock_holdings").fetchall()
        watchlist = conn.execute("SELECT id, ticker FROM us_watchlist_history").fetchall()

        all_tickers = [r["ticker"] for r in holdings] + [r["ticker"] for r in watchlist]
        if not all_tickers:
            logger.info("No open holdings or watchlist tickers; skipping price refresh.")
            return {"holdings_updated": 0, "watchlist_updated": 0, "positions_closed": 0}
        prices = _fetch_latest_prices(all_tickers)
        if not prices:
            logger.info("No holdings/watchlist prices to update.")
            return {"holdings_updated": 0, "watchlist_updated": 0, "positions_closed": 0}

        holdings_updated = 0
        positions_closed = 0

        for h in holdings:
            ticker = str(h["ticker"]).upper()
            quote = prices.get(ticker)
            if not quote:
                continue

            current_price = quote["close"]
            buy_price = float(h["buy_price"] or 0)
            stop_loss = float(h["stop_loss"]) if h["stop_loss"] is not None else None
            target_price = float(h["target_price"]) if h["target_price"] is not None else None

            exit_kind: str | None = None
            if AUTO_CLOSE_ENABLED:
                if stop_loss is not None and stop_loss > 0 and current_price <= stop_loss:
                    exit_kind = "stop_loss"
                elif target_price is not None and target_price > 0 and current_price >= target_price:
                    if AUTO_CLOSE_ON_TARGET:
                        exit_kind = "target_price"
                    else:
                        logger.info(
                            "TARGET REACHED (holding for AI/EOD review; AUTO_CLOSE_ON_TARGET=false) %s: "
                            "current=$%.2f >= target=$%.2f (buy=$%.2f)",
                            ticker,
                            current_price,
                            target_price,
                            buy_price,
                        )

            if exit_kind:
                profit_rate = (
                    round(((current_price - buy_price) / buy_price) * 100.0, 2)
                    if buy_price > 0
                    else 0.0
                )
                try:
                    buy_dt = datetime.strptime(str(h["buy_date"])[:10], "%Y-%m-%d")
                    holding_days = max(0, (datetime.now() - buy_dt).days)
                except Exception:
                    holding_days = 0

                logger.info(
                    "AUTO-CLOSE [%s] %s: buy=$%.2f -> sell=$%.2f (%+.2f%%, %dd)",
                    exit_kind,
                    ticker,
                    buy_price,
                    current_price,
                    profit_rate,
                    holding_days,
                )

                if not dry_run:
                    conn.execute(
                        """
                        INSERT INTO us_trading_history (
                            account_key, account_name, ticker, company_name,
                            buy_price, buy_date, sell_price, sell_date,
                            profit_rate, holding_days, scenario,
                            trigger_type, trigger_mode, sector, exit_kind
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            h["account_key"],
                            h["account_name"],
                            ticker,
                            h["company_name"],
                            buy_price,
                            h["buy_date"],
                            current_price,
                            today_str,
                            profit_rate,
                            holding_days,
                            h["scenario"],
                            h["trigger_type"],
                            h["trigger_mode"],
                            h["sector"],
                            exit_kind,
                        ),
                    )
                    conn.execute("DELETE FROM us_stock_holdings WHERE id = ?", (h["id"],))
                    if exit_kind == "stop_loss":
                        conn.execute(
                            """
                            UPDATE us_analysis_performance_tracker
                            SET hit_stop_loss = 1, last_updated = ?
                            WHERE ticker = ? AND was_traded = 1
                            """,
                            (now_iso, ticker),
                        )
                    elif exit_kind == "target_price":
                        conn.execute(
                            """
                            UPDATE us_analysis_performance_tracker
                            SET hit_target = 1, last_updated = ?
                            WHERE ticker = ? AND was_traded = 1
                            """,
                            (now_iso, ticker),
                        )
                positions_closed += 1
            else:
                if not dry_run:
                    conn.execute(
                        "UPDATE us_stock_holdings SET current_price = ?, last_updated = ? WHERE id = ?",
                        (current_price, now_iso, h["id"]),
                    )
                holdings_updated += 1

        watchlist_updated = 0
        for w in watchlist:
            ticker = str(w["ticker"]).upper()
            quote = prices.get(ticker)
            if not quote:
                continue
            if not dry_run:
                conn.execute(
                    "UPDATE us_watchlist_history SET current_price = ? WHERE id = ?",
                    (quote["close"], w["id"]),
                )
            watchlist_updated += 1

        if not dry_run:
            conn.commit()

    stats = {
        "holdings_updated": holdings_updated,
        "watchlist_updated": watchlist_updated,
        "positions_closed": positions_closed,
    }
    logger.info("Price refresh & exit check complete: %s", stats)
    return stats


def export_dashboard_json() -> None:
    """Generate fresh US dashboard JSON and atomically publish into DASHBOARD_DATA_DIR."""
    rc = _run_py("examples/generate_us_dashboard_json.py", ["--no-translation"])
    if rc != 0:
        raise RuntimeError(f"generate_us_dashboard_json.py failed with code {rc}")

    src_json = PROJECT_ROOT / "examples" / "dashboard" / "public" / "us_dashboard_data.json"
    if not src_json.exists():
        raise FileNotFoundError(f"Expected generated JSON at {src_json}")

    DASHBOARD_DATA_DIR.mkdir(parents=True, exist_ok=True)
    for filename in ("us_dashboard_data.json", "us_dashboard_data_en.json"):
        target = DASHBOARD_DATA_DIR / filename
        tmp = DASHBOARD_DATA_DIR / f".{filename}.tmp"
        shutil.copy2(src_json, tmp)
        os.replace(tmp, target)
        logger.info("Published %s (%d bytes)", target, target.stat().st_size)


def backup_database(keep_last: int = 14) -> Path:
    """Create a consistent online SQLite backup using sqlite3's backup API."""
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    dest = BACKUP_DIR / f"stock_tracking_db_{stamp}.sqlite"

    with sqlite3.connect(str(DB_PATH)) as src, sqlite3.connect(str(dest)) as dst:
        src.backup(dst)
    logger.info("Database backed up to %s (%d bytes)", dest, dest.stat().st_size)

    backups = sorted(BACKUP_DIR.glob("stock_tracking_db_*.sqlite"), reverse=True)
    for stale in backups[keep_last:]:
        stale.unlink(missing_ok=True)
        logger.info("Pruned old backup: %s", stale.name)
    return dest


def main() -> int:
    parser = argparse.ArgumentParser(description="PRISM US LLM-Free Daily Worker Runner")
    parser.add_argument(
        "--mode",
        choices=["init", "morning", "exits", "afternoon", "tracker", "export", "backup"],
        required=True,
    )
    parser.add_argument("--dry-run", action="store_true", help="Log actions without modifying SQLite")
    parser.add_argument("--force", action="store_true", help="Run even on US market holidays/weekends")
    args = parser.parse_args()

    # Intraday exits ticks skip cleanly if a longer scan/tracker holds the lock;
    # scheduled batch modes wait briefly for any quick exits tick to finish.
    with _run_lock(non_blocking=(args.mode == "exits")) as acquired:
        if not acquired:
            logger.info("Another run_us_daily job is active; skipping --mode %s.", args.mode)
            return 0

        ensure_database_initialized()

        if args.mode == "init":
            en_file = DASHBOARD_DATA_DIR / "us_dashboard_data_en.json"
            if not en_file.exists():
                logger.info("Initial dashboard snapshot missing; exporting now...")
                export_dashboard_json()
            else:
                logger.info("Dashboard snapshot already exists at %s", en_file)
            return 0

        if args.mode == "backup":
            backup_database()
            return 0

        if args.mode == "export":
            export_dashboard_json()
            return 0

        if args.mode in {"morning", "exits", "afternoon", "tracker"} and not args.force:
            if not _is_us_market_day():
                logger.info("US market is closed today; skipping --mode %s (use --force to override).", args.mode)
                return 0

        if args.mode == "morning":
            _run_py("prism-us/us_trigger_batch.py", ["morning", "--output", str(TRIGGER_OUTPUT_PATH)])
            ingest_trigger_candidates("morning", dry_run=args.dry_run)
            refresh_prices_and_auto_close(dry_run=args.dry_run)
            if not args.dry_run:
                export_dashboard_json()
            return 0

        if args.mode == "exits":
            stats = refresh_prices_and_auto_close(dry_run=args.dry_run)
            if not args.dry_run and any(stats.values()):
                export_dashboard_json()
            return 0

        if args.mode == "afternoon":
            _run_py("prism-us/us_trigger_batch.py", ["afternoon", "--output", str(TRIGGER_OUTPUT_PATH)])
            ingest_trigger_candidates("afternoon", dry_run=args.dry_run)
            refresh_prices_and_auto_close(dry_run=args.dry_run)
            _run_py("prism-us/us_performance_tracker_batch.py", ["--dry-run"] if args.dry_run else [])
            if not args.dry_run:
                export_dashboard_json()
            return 0

        if args.mode == "tracker":
            _run_py("prism-us/us_performance_tracker_batch.py", ["--dry-run"] if args.dry_run else [])
            if not args.dry_run:
                export_dashboard_json()
            return 0

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
