# Coolify Self-Hosting (`my-deploy`)

Two-service Docker Compose stack for running the **LLM-free US PRISM worker** and your custom **`my-dashboard`** UI on a Coolify homeserver (`linux/amd64` or `arm64`) with zero modifications to upstream PRISM files.

## Coolify Setup

1. Push your `main` branch to `https://github.com/ngort01/prism-insight`.
2. In Coolify: **Projects → New Resource → Public/Private Repository** → select `ngort01/prism-insight` (`main`).
3. **Build Pack:** `Docker Compose`
4. **Docker Compose Location:** `/my-deploy/docker-compose.yml` (keep **Base Directory** as `/`)
5. **Domains:** Assign a domain only to **`prism-dashboard`** (port `3000`). Leave **`prism-worker`** with no domain.
6. **Optional Environment Variables** (defaults are already set):
   - `TZ=America/New_York`
   - `PRISM_US_MARKET_DATA_SOURCES=yfinance`
   - `US_SCREENING_UNIVERSE=major_indices`
   - `AUTO_CLOSE_PAPER_POSITIONS=true` (auto-closes paper positions in SQLite when `stop_loss` is breached)
   - `AUTO_CLOSE_ON_TARGET=false` (O'Neil default: logs `target_price` hits for AI/EOD review instead of capping winners intraday; set `true` to also auto-close on `target_price`)
   - `CANDIDATE_LEDGER_ENABLED=true` and `CANDIDATE_LEDGER_DB=/data/runtime/candidate_ledger.sqlite` (persists candidate ledger + screening input replay snapshots on `/data`; set `CANDIDATE_LEDGER_ENABLED=false` to disable)
   - `PRISM_API_TOKEN=<random-secret>` (recommended Bearer token for `/api/agent/*` read + write-back API; fails closed with `503` if unset)
   - `PRISM_API_AUTH_MODE=bearer` (set to `cloudflare_only` only if you intentionally rely solely on Cloudflare Access with no Bearer token)
7. Click **Deploy**.

> **Security note:** `my-dashboard` has no built-in user login. Keep it behind Cloudflare Access, Tailscale, or Coolify forward-auth.

## Remote Agent API (`/api/agent/*`)

`prism-worker` runs an internal HTTP API on port `8787` (Docker network only), proxied by `prism-dashboard` at `/api/agent/*`:

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/agent/health` | DB/trigger status and row counts |
| `GET` | `/api/agent/context` | Latest `trigger_results_us.json`, live US market regime & production buy-gate flags (`market_gate`, 15m TTL cache), recent cronjob candidates, holdings, watchlist, trade history, and portfolio limits (`?date=`, `?days=14`, `?ticker=`, `?decision=`, `?limit=100`, `?include_market_gate=true`, `?refresh_market_gate=false`) |
| `POST` | `/api/agent/decisions` | Write back AI `buy` / `watch` / `skip` / `sell` / `hold_review` decisions to SQLite and immediately refresh `us_dashboard_data_en.json` |
| `POST` | `/api/agent/export` | Re-export `us_dashboard_data_en.json` on demand |

### Calling from a local machine behind Cloudflare Access

Browser logins (`CF_Authorization` cookie) cannot be used by terminal scripts. To call the API locally:
1. In Cloudflare Zero Trust: **Access → Service Auth → Service Tokens → Create Service Token**.
2. In your PRISM Cloudflare Access Application: add a **Service Auth** policy selecting that token.
3. Add these variables to your local gitignored `.env`:
   ```dotenv
   PRISM_REMOTE_URL=https://your-prism-domain.example.com
   CF_ACCESS_CLIENT_ID=<your-cf-client-id>
   CF_ACCESS_CLIENT_SECRET=<your-cf-client-secret>
   PRISM_API_TOKEN=<same-token-as-coolify>
   ```
4. Verify locally:
   ```bash
   python my-deploy/remote_client.py health
   python my-deploy/remote_client.py context --days 7
   ```

## Manual Commands (Coolify → `prism-worker` Terminal)

```bash
# Run an immediate afternoon scan + tracker + export (even on weekends with --force)
python3 /app/my-deploy/run_us_daily.py --mode afternoon --force

# Run a dry-run price & stop-loss/target exit check (no DB writes)
python3 /app/my-deploy/run_us_daily.py --mode exits --force --dry-run

# Re-export dashboard JSON immediately
python3 /app/my-deploy/run_us_daily.py --mode export

# Trigger an on-demand SQLite hot backup into /data/backups/
python3 /app/my-deploy/run_us_daily.py --mode backup
```

## Schedule (`crontab.us`, `TZ=America/New_York`)

| Time (ET) | Days | Mode | Action |
| :--- | :--- | :--- | :--- |
| `09:35–16:05` (every 15m) | Mon–Fri | `exits` | Intraday live price refresh, hard `stop_loss` auto-close, JSON export (`35,50 9`, `5,20,35,50 10-15`, `5 16`) |
| `10:15` | Mon–Fri | `morning` | Morning US triggers, candidate logging, price refresh, hard stop check, JSON export |
| `16:30` | Mon–Fri | `afternoon` | Afternoon US triggers, candidate logging, auto-exits, tracker, JSON export |
| `17:30` | Mon–Fri | `tracker` | Finalized post-close 7D/14D/30D tracker update + JSON export |
| `03:00` | Sunday | `backup` | Consistent SQLite hot backup (retains last 14 snapshots) |
