#!/usr/bin/env bash
# Lunaria OpenClaw Bridge Helper CLI
# Allows OpenClaw to fetch financial data and execute actions on Lunaria.

set -e

API_KEY="${LUNARIA_AGENT_API_KEY:-}"
if [ -z "${API_KEY//[[:space:]]/}" ]; then
  echo '{"error": "LUNARIA_AGENT_API_KEY environment variable is required"}'
  exit 1
fi

validate_lunaria_url() {
  local url="$1"
  local lower_url
  lower_url="$(printf '%s' "$url" | tr '[:upper:]' '[:lower:]')"
  case "$lower_url" in
    https://*)
      return 0
      ;;
    http://*)
      if [ "${LUNARIA_ALLOW_INSECURE_HTTP:-0}" = "1" ]; then
        return 0
      fi
      local rest="${lower_url#http://}"
      local authority="${rest%%[/?#]*}"
      if [[ "$authority" == *@* ]]; then
        echo '{"error": "Refusing insecure HTTP LUNARIA_URL with userinfo; use https:// or set LUNARIA_ALLOW_INSECURE_HTTP=1"}'
        return 1
      fi
      local host
      if [[ "$authority" == \[*\]* ]]; then
        host="${authority%%]*}]"
      else
        host="${authority%%:*}"
      fi
      case "$host" in
        localhost|127.0.0.1|\[::1\]|lunaria-backend)
          return 0
          ;;
        *)
          echo '{"error": "Refusing insecure HTTP LUNARIA_URL for non-loopback host; use https:// or set LUNARIA_ALLOW_INSECURE_HTTP=1"}'
          return 1
          ;;
      esac
      ;;
    *)
      echo '{"error": "LUNARIA_URL must use https:// (or http:// for loopback hosts)"}'
      return 1
      ;;
  esac
}

if [ -z "${LUNARIA_URL:-}" ]; then
  if curl -s --max-time 1 http://lunaria-backend:3001/api/agent/info >/dev/null 2>&1; then
    LUNARIA_URL="http://lunaria-backend:3001/api"
  elif curl -s --max-time 1 http://172.22.0.1:3001/api/agent/info >/dev/null 2>&1; then
    LUNARIA_URL="http://172.22.0.1:3001/api"
  else
    LUNARIA_URL="http://localhost:3001/api"
  fi
else
  validate_lunaria_url "$LUNARIA_URL" || exit 1
fi

COMMAND="${1:-info}"

case "$COMMAND" in
  info)
    curl -s -H "x-api-key: $API_KEY" "$LUNARIA_URL/agent/info"
    ;;

  overview|networth|accounts)
    curl -s -H "x-api-key: $API_KEY" "$LUNARIA_URL/agent/overview"
    ;;

  transactions|tx)
    DAYS="${2:-7}"
    LIMIT="${3:-20}"
    curl -s --get \
      -H "x-api-key: $API_KEY" \
      --data-urlencode "days=$DAYS" \
      --data-urlencode "limit=$LIMIT" \
      "$LUNARIA_URL/agent/transactions"
    ;;

  budget)
    MONTH="${2:-}"
    curl -s --get \
      -H "x-api-key: $API_KEY" \
      --data-urlencode "month=$MONTH" \
      "$LUNARIA_URL/agent/budget"
    ;;

  set-budget|budget-set)
    MONTH="${2:-}"
    ARG3="${3:-}"
    ARG4="${4:-}"
    ARG5="${5:-expense}"

    if [ -z "$MONTH" ] || [ -z "$ARG3" ]; then
      echo '{"error": "Usage: ./lunaria.sh set-budget <YYYY-MM> <category> <amount> [expense|income] OR ./lunaria.sh set-budget <YYYY-MM> \x27[{\"category\":\"Food\",\"amount\":500}]\x27"}'
      exit 1
    fi

    if [[ "$ARG3" =~ ^\[.* ]]; then
      if command -v python3 >/dev/null 2>&1; then
        PAYLOAD="$(python3 -c '
import json, sys
entries = json.loads(sys.argv[2])
if not isinstance(entries, list):
    raise SystemExit("entries must be a JSON array")
print(json.dumps({"month": sys.argv[1], "entries": entries}))
' "$MONTH" "$ARG3")"
      elif command -v jq >/dev/null 2>&1; then
        PAYLOAD="$(jq -cn --arg month "$MONTH" --argjson entries "$ARG3" 'if ($entries | type) == "array" then {month: $month, entries: $entries} else error("entries must be a JSON array") end')"
      else
        echo '{"error": "python3 or jq is required to serialize JSON payloads"}'
        exit 1
      fi
    else
      if [ -z "$ARG4" ]; then
        echo '{"error": "Usage: ./lunaria.sh set-budget <YYYY-MM> <category> <amount> [expense|income]"}'
        exit 1
      fi
      if command -v python3 >/dev/null 2>&1; then
        PAYLOAD="$(python3 -c '
import json, math, sys
amount = float(sys.argv[3])
if not math.isfinite(amount):
    raise SystemExit("amount must be a finite number")
if amount.is_integer():
    amount = int(amount)
print(json.dumps({"month": sys.argv[1], "category": sys.argv[2], "amount": amount, "type": sys.argv[4]}))
' "$MONTH" "$ARG3" "$ARG4" "$ARG5")"
      elif command -v jq >/dev/null 2>&1; then
        PAYLOAD="$(jq -cn --arg month "$MONTH" --arg category "$ARG3" --arg amount "$ARG4" --arg type "$ARG5" '($amount | tonumber) as $n | if ($n | isfinite) then {month: $month, category: $category, amount: $n, type: $type} else error("amount must be a finite number") end')"
      else
        echo '{"error": "python3 or jq is required to serialize JSON payloads"}'
        exit 1
      fi
    fi

    curl -s -X POST \
      -H "Content-Type: application/json" \
      -H "x-api-key: $API_KEY" \
      -d "$PAYLOAD" \
      "$LUNARIA_URL/agent/budget"
    ;;

  briefing)
    curl -s -H "x-api-key: $API_KEY" "$LUNARIA_URL/agent/briefing"
    ;;

  categorize)
    TX_ID="${2:-}"
    CATEGORY="${3:-}"
    SUBCAT="${4:-}"
    APPLY_ALL="${5:-false}"

    if [ -z "$TX_ID" ] || [ -z "$CATEGORY" ]; then
      echo '{"error": "Usage: ./lunaria.sh categorize <transactionId> <category> [subCategory] [applyToMerchant]"}'
      exit 1
    fi

    if [ "$APPLY_ALL" != "true" ] && [ "$APPLY_ALL" != "false" ]; then
      echo '{"error": "applyToMerchant must be true or false"}'
      exit 1
    fi

    if command -v python3 >/dev/null 2>&1; then
      PAYLOAD="$(python3 -c '
import json, sys
print(json.dumps({
    "transactionId": sys.argv[1],
    "category": sys.argv[2],
    "subCategory": sys.argv[3],
    "applyToMerchant": sys.argv[4] == "true",
}))
' "$TX_ID" "$CATEGORY" "$SUBCAT" "$APPLY_ALL")"
    elif command -v jq >/dev/null 2>&1; then
      PAYLOAD="$(jq -cn --arg tx "$TX_ID" --arg cat "$CATEGORY" --arg sub "$SUBCAT" --argjson apply "$APPLY_ALL" '{transactionId: $tx, category: $cat, subCategory: $sub, applyToMerchant: $apply}')"
    else
      echo '{"error": "python3 or jq is required to serialize JSON payloads"}'
      exit 1
    fi

    curl -s -X POST \
      -H "Content-Type: application/json" \
      -H "x-api-key: $API_KEY" \
      -d "$PAYLOAD" \
      "$LUNARIA_URL/agent/categorize"
    ;;

  *)
    echo "Usage: ./lunaria.sh [info|overview|transactions <days> <limit>|budget [YYYY-MM]|set-budget <YYYY-MM> <category> <amount>|briefing|categorize <id> <category>]"
    exit 1
    ;;
esac
