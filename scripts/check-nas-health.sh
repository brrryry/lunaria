#!/usr/bin/env bash
# ==============================================================================
# Lunaria NAS Health Check & Transition Alert Script
#
# Probes the backend (/api/health) and website containers and sends an alert
# to OPS_ALERT_WEBHOOK_URL only when health transitions between ok <-> down.
# ==============================================================================

set -euo pipefail

ENV_FILE="${ENV_FILE:-/volume1/docker/stacks/lunaria/.env}"
BACKEND_HEALTH_URL="${BACKEND_HEALTH_URL:-http://127.0.0.1:3001/api/health}"
WEBSITE_HEALTH_URL="${WEBSITE_HEALTH_URL:-http://127.0.0.1:3003/}"
STATE_FILE="${STATE_FILE:-/tmp/lunaria-health.state}"

if [ -f "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

send_webhook() {
  local severity="$1"
  local title="$2"
  local message="$3"

  if [ -z "${OPS_ALERT_WEBHOOK_URL:-}" ]; then
    return 0
  fi

  if [[ "$OPS_ALERT_WEBHOOK_URL" == *"discord.com/api/webhooks"* ]] || [[ "$OPS_ALERT_WEBHOOK_URL" == *"discordapp.com/api/webhooks"* ]]; then
    curl -fsS -X POST -H "Content-Type: application/json" \
      -d "{\"content\":\"[lunaria-health] ${title}: ${message}\"}" \
      "$OPS_ALERT_WEBHOOK_URL" >/dev/null 2>&1 || true
  elif [[ "$OPS_ALERT_WEBHOOK_URL" == *"hooks.slack.com"* ]]; then
    curl -fsS -X POST -H "Content-Type: application/json" \
      -d "{\"text\":\"[lunaria-health] *${title}*: ${message}\"}" \
      "$OPS_ALERT_WEBHOOK_URL" >/dev/null 2>&1 || true
  else
    curl -fsS -X POST -H "Content-Type: application/json" \
      -d "{\"service\":\"lunaria-health\",\"severity\":\"${severity}\",\"title\":\"${title}\",\"message\":\"${message}\"}" \
      "$OPS_ALERT_WEBHOOK_URL" >/dev/null 2>&1 || true
  fi
}

FAILURES=()
if ! curl -fsS --max-time 5 "$BACKEND_HEALTH_URL" >/dev/null 2>&1; then
  FAILURES+=("backend (${BACKEND_HEALTH_URL})")
fi
if ! curl -fsS --max-time 5 "$WEBSITE_HEALTH_URL" >/dev/null 2>&1; then
  FAILURES+=("website (${WEBSITE_HEALTH_URL})")
fi

PREV_STATE="ok"
if [ -f "$STATE_FILE" ]; then
  PREV_STATE="$(cat "$STATE_FILE" 2>/dev/null || echo "ok")"
fi

if [ "${#FAILURES[@]}" -gt 0 ]; then
  NEW_STATE="down"
  DETAILS="Unreachable: ${FAILURES[*]}"
  echo "❌ Lunaria health check FAILED — ${DETAILS}"
  if [ "$PREV_STATE" != "down" ]; then
    send_webhook "error" "Lunaria Service Down" "$DETAILS on $(hostname)"
  fi
  echo "$NEW_STATE" > "$STATE_FILE"
  exit 1
fi

echo "✅ Lunaria health check OK (backend + website healthy)"
if [ "$PREV_STATE" = "down" ]; then
  send_webhook "info" "Lunaria Service Recovered" "Backend and website are healthy again on $(hostname)"
fi
echo "ok" > "$STATE_FILE"
