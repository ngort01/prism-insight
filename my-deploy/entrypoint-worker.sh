#!/usr/bin/env bash
set -euo pipefail

DATA_ROOT="${PRISM_DATA_ROOT:-/data}"
mkdir -p "${DATA_ROOT}/dashboard" "${DATA_ROOT}/backups" "${DATA_ROOT}/logs"

# Ensure SQLite DB and trigger results live on the persistent volume while
# upstream scripts continue reading them from /app/ without code edits.
ln -sfn "${DATA_ROOT}/stock_tracking_db.sqlite" /app/stock_tracking_db.sqlite
ln -sfn "${DATA_ROOT}/trigger_results_us.json" /app/trigger_results_us.json

# Initialize SQLite schemas and publish an initial dashboard snapshot if missing
python3 /app/my-deploy/run_us_daily.py --mode init

echo "[prism-worker] Starting supercronic (TZ=${TZ:-America/New_York})..."
exec supercronic /app/my-deploy/crontab.us
