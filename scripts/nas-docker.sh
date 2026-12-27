#!/usr/bin/env bash
# ==============================================================================
# Scoped NAS Docker Control Wrapper
#
# Invokes `~/.local/bin/nas-docker-ctl` on the NAS, which enforces an
# allow-list of stacks (lunaria, media, pp, databases, pw) and safe actions
# (status, start, stop, restart, logs).
#
# Configuration is loaded from (in increasing precedence):
#   1. Gitignored .env.deploy (or scripts/.deploy-nas.env)
#   2. Environment variables: NAS_USER, NAS_HOST, NAS_PORT, NAS_DOCKER_SSH_KEY
#
# Usage:
#   bash scripts/nas-docker.sh status [lunaria|media|pp|databases|pw|all]
#   bash scripts/nas-docker.sh start <stack> [service]
#   bash scripts/nas-docker.sh stop <stack> [service]
#   bash scripts/nas-docker.sh restart <stack> [service]
#   bash scripts/nas-docker.sh logs <stack> [service] [lines]
# ==============================================================================

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

for DEPLOY_ENV_FILE in "${REPO_ROOT}/.env.deploy" "${REPO_ROOT}/scripts/.deploy-nas.env"; do
  if [ -f "$DEPLOY_ENV_FILE" ]; then
    set -a
    # shellcheck disable=SC1090
    source "$DEPLOY_ENV_FILE"
    set +a
    break
  fi
done

NAS_USER="${NAS_USER:-}"
NAS_HOST="${NAS_HOST:-}"
NAS_PORT="${NAS_PORT:-22}"
SSH_KEY="${NAS_DOCKER_SSH_KEY:-$HOME/.ssh/nas}"

if [ -z "${NAS_USER}" ] || [ -z "${NAS_HOST}" ]; then
  echo "Error: NAS_USER and NAS_HOST must be set in .env.deploy or environment." >&2
  exit 1
fi

if [ ! -f "${SSH_KEY}" ]; then
  echo "Error: SSH key not found at ${SSH_KEY}." >&2
  exit 1
fi

if [ $# -lt 1 ]; then
  echo "Usage: $0 <status|start|stop|restart|logs> <stack|all> [service] [lines]" >&2
  exit 1
fi

REMOTE_ARGS=""
for arg in "$@"; do
  printf -v quoted '%q' "$arg"
  REMOTE_ARGS+=" ${quoted}"
done

exec ssh \
  -p "${NAS_PORT}" \
  -i "${SSH_KEY}" \
  -o IdentitiesOnly=yes \
  -o BatchMode=yes \
  -o StrictHostKeyChecking=accept-new \
  "${NAS_USER}@${NAS_HOST}" \
  "\$HOME/.local/bin/nas-docker-ctl${REMOTE_ARGS}"
