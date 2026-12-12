#!/usr/bin/env python3
"""
Local CLI client for PRISM's remote Agent API (/api/agent/*).

Reads connection details from environment variables or a local gitignored .env file:
  PRISM_REMOTE_URL         e.g. https://prism.yourdomain.com
  CF_ACCESS_CLIENT_ID      Cloudflare Access Service Token Client ID (if behind CF Access)
  CF_ACCESS_CLIENT_SECRET  Cloudflare Access Service Token Client Secret (if behind CF Access)
  PRISM_API_TOKEN          Bearer token configured in Coolify (if PRISM_API_AUTH_MODE=bearer)

Usage:
  python my-deploy/remote_client.py health
  python my-deploy/remote_client.py context --days 7 --limit 50
  python my-deploy/remote_client.py context --date 2026-12-11 --output /tmp/context.json
  python my-deploy/remote_client.py post-decisions --file decisions.json
  python my-deploy/remote_client.py export
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv_file(path: Path) -> None:
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def _build_headers(has_body: bool = False) -> dict[str, str]:
    headers: dict[str, str] = {
        "Accept": "application/json",
        "User-Agent": "prism-remote-client/1.0",
    }
    if has_body:
        headers["Content-Type"] = "application/json"

    cf_id = os.environ.get("CF_ACCESS_CLIENT_ID", "").strip()
    cf_secret = os.environ.get("CF_ACCESS_CLIENT_SECRET", "").strip()
    if cf_id and cf_secret:
        headers["CF-Access-Client-Id"] = cf_id
        headers["CF-Access-Client-Secret"] = cf_secret

    token = os.environ.get("PRISM_API_TOKEN", "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"

    return headers


def _request(method: str, path: str, query: dict[str, str] | None = None, body: Any = None) -> Any:
    base_url = os.environ.get("PRISM_REMOTE_URL", "").strip().rstrip("/")
    if not base_url:
        raise SystemExit("PRISM_REMOTE_URL is not set (add it to .env or environment).")

    url = f"{base_url}/api/agent/{path.lstrip('/')}"
    if query:
        filtered = {k: v for k, v in query.items() if v is not None and v != ""}
        if filtered:
            url = f"{url}?{urllib.parse.urlencode(filtered)}"

    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=_build_headers(has_body=data is not None), method=method)

    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            content_type = resp.headers.get("Content-Type", "")
            raw = resp.read().decode("utf-8", errors="replace")
            if "text/html" in content_type.lower():
                raise SystemExit(
                    "Received HTML instead of JSON — likely redirected to Cloudflare Access login. "
                    "Check CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET in your local .env."
                )
            return json.loads(raw)
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")
        raise SystemExit(f"HTTP {exc.code} from {path}: {err_body[:500]}") from exc
    except urllib.error.URLError as exc:
        raise SystemExit(f"Connection failed: {exc.reason}") from exc


def main() -> int:
    _load_dotenv_file(PROJECT_ROOT / ".env")

    parser = argparse.ArgumentParser(description="PRISM Remote Agent API client")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("health", help="Check remote worker DB & trigger status")

    ctx = sub.add_parser("context", help="Fetch latest triggers, candidates, holdings, watchlist & history")
    ctx.add_argument("--date", default="", help="Exact analysis_date (YYYY-MM-DD)")
    ctx.add_argument("--days", type=int, default=14, help="Lookback window in days (default: 14)")
    ctx.add_argument("--limit", type=int, default=100, help="Max rows per section (default: 100)")
    ctx.add_argument("--ticker", default="", help="Filter by ticker symbol")
    ctx.add_argument("--decision", default="", help="Filter candidates by decision (BUY|WATCH|SKIP)")
    ctx.add_argument("--no-triggers", action="store_true", help="Omit trigger_results_us.json payload")
    ctx.add_argument("--no-market-gate", action="store_true", help="Omit live US market regime & buy-gate status")
    ctx.add_argument("--refresh-market-gate", action="store_true", help="Bypass 15m cache for US market gate status")
    ctx.add_argument("--output", default="", help="Optional path to save JSON output")

    post = sub.add_parser("post-decisions", help="Submit AI decisions JSON file to remote SQLite")
    post.add_argument("--file", required=True, help="Path to JSON file (object, array, or {decisions:[...]})")
    post.add_argument("--no-export", action="store_true", help="Skip immediate dashboard JSON re-export")

    sub.add_parser("export", help="Trigger immediate dashboard JSON re-export on remote worker")
    sub.add_parser("prune-watchlist", help="Remove rejected (no_entry/skip) rows from remote us_watchlist_history")

    args = parser.parse_args()

    if args.command == "health":
        res = _request("GET", "health")
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0

    if args.command == "context":
        res = _request(
            "GET",
            "context",
            query={
                "date": args.date,
                "days": str(args.days),
                "limit": str(args.limit),
                "ticker": args.ticker,
                "decision": args.decision,
                "include_triggers": "false" if args.no_triggers else "true",
                "include_market_gate": "false" if args.no_market_gate else "true",
                "refresh_market_gate": "true" if args.refresh_market_gate else "false",
            },
        )
        text = json.dumps(res, indent=2, ensure_ascii=False)
        if args.output:
            Path(args.output).write_text(text, encoding="utf-8")
            print(f"Saved context to {args.output} ({len(res.get('candidates', []))} candidates)")
        else:
            print(text)
        return 0

    if args.command == "post-decisions":
        payload = json.loads(Path(args.file).read_text(encoding="utf-8"))
        res = _request(
            "POST",
            "decisions",
            query={"export": "false" if args.no_export else "true"},
            body=payload,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0

    if args.command == "export":
        res = _request("POST", "export")
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0

    if args.command == "prune-watchlist":
        res = _request("POST", "watchlist/prune")
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
