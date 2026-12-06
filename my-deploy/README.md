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
   - `AUTO_CLOSE_PAPER_POSITIONS=true` (auto-closes paper positions in SQLite when `stop_loss` or `target_price` is hit)
7. Click **Deploy**.

> **Security note:** `my-dashboard` has no built-in authentication. Keep it behind your LAN/Tailscale or enable Coolify's HTTP Basic Auth / forward-auth middleware if exposed publicly.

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
| `10:15` | Mon–Fri | `morning` | Morning US triggers, candidate logging, price refresh, auto-exits, JSON export |
| `13:00` | Mon–Fri | `exits` | Midday price refresh, auto-exits, JSON export |
| `16:30` | Mon–Fri | `afternoon` | Afternoon US triggers, candidate logging, auto-exits, tracker, JSON export |
| `17:30` | Mon–Fri | `tracker` | Finalized post-close 7D/14D/30D tracker update + JSON export |
| `03:00` | Sunday | `backup` | Consistent SQLite hot backup (retains last 14 snapshots) |
