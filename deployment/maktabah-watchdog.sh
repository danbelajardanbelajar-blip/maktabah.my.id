#!/usr/bin/env bash
set -euo pipefail

SERVICE="maktabah.service"
URL="http://127.0.0.1:3000/"
STATE_DIR="/run/maktabah-watchdog"
FAIL_FILE="$STATE_DIR/failures"
MAX_FAILS=3
GRACE_SECONDS=60

mkdir -p "$STATE_DIR"

# Only watch when the service is active (ignore intentional stops or activating).
if ! systemctl is-active --quiet "$SERVICE"; then
  echo 0 > "$FAIL_FILE"
  exit 0
fi

# Skip health check right after service startup while large databases load.
start_usec=$(systemctl show -p ExecMainStartTimestampMonotonic --value "$SERVICE" 2>/dev/null || echo 0)
now_usec=$(awk '{print int($1 * 1000000)}' /proc/uptime)
if [[ "$start_usec" =~ ^[0-9]+$ ]] && [ "$start_usec" -gt 0 ]; then
  age_sec=$(( (now_usec - start_usec) / 1000000 ))
  if [ "$age_sec" -lt "$GRACE_SECONDS" ]; then
    exit 0
  fi
fi

# Any HTTP response (including 503 during transfer/maintenance) proves the event loop is alive.
http_code=$(curl -sS -o /dev/null -w "%{http_code}" --max-time 8 "$URL" || true)
if [[ "$http_code" =~ ^[1-5][0-9][0-9]$ ]]; then
  echo 0 > "$FAIL_FILE"
  exit 0
fi

fails=0
if [ -f "$FAIL_FILE" ]; then
  fails=$(cat "$FAIL_FILE" 2>/dev/null || echo 0)
fi
[[ "$fails" =~ ^[0-9]+$ ]] || fails=0
fails=$((fails + 1))
echo "$fails" > "$FAIL_FILE"

logger -t maktabah-watchdog "Unresponsive on $URL (http_code=$http_code, attempt $fails/$MAX_FAILS)"

if [ "$fails" -ge "$MAX_FAILS" ]; then
  logger -t maktabah-watchdog "Restarting $SERVICE after $fails consecutive failed checks"
  echo 0 > "$FAIL_FILE"
  systemctl restart "$SERVICE"
fi
