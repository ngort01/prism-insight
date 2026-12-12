#!/usr/bin/env bash
set -euo pipefail

DATA_ROOT="${PRISM_DATA_ROOT:-/data}"
mkdir -p "${DATA_ROOT}/dashboard" "${DATA_ROOT}/backups" "${DATA_ROOT}/logs" "${DATA_ROOT}/runtime"

# Ensure SQLite DB and trigger results live on the persistent volume while
# upstream scripts continue reading them from /app/ without code edits.
ln -sfn "${DATA_ROOT}/stock_tracking_db.sqlite" /app/stock_tracking_db.sqlite
ln -sfn "${DATA_ROOT}/trigger_results_us.json" /app/trigger_results_us.json

# Initialize SQLite schemas and publish an initial dashboard snapshot if missing
python3 /app/my-deploy/run_us_daily.py --mode init

# Start internal Agent API (reachable only on the Compose network by prism-dashboard)
echo "[prism-worker] Starting internal Agent API on port ${PRISM_AGENT_API_PORT:-8787}..."
python3 /app/my-deploy/agent_api.py &
API_PID=$!

cleanup() {
  echo "[prism-worker] Stopping services..."
  kill "${API_PID}" 2>/dev/null || true
}
trap cleanup TERM INT EXIT

echo "[prism-worker] Starting supercronic (TZ=${TZ:-America/New_York})..."
supercronic /app/my-deploy/crontab.us &
CRON_PID=$!

# Exit container if either process dies so Docker/Coolify restarts it cleanly
wait -n "${API_PID}" "${CRON_PID}"
EXIT_CODE=$?
kill "${API_PID}" "${CRON_PID}" 2>/dev/null || true
exit "${EXIT_CODE}"
