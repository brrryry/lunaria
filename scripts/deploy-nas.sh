#!/usr/bin/env bash
# ==============================================================================
# Lunaria -> Dockge NAS Deployment Script
#
# Configuration is loaded from (in increasing precedence):
#   1. Gitignored .env.deploy (or scripts/.deploy-nas.env)
#   2. Environment variables: NAS_USER, NAS_HOST, NAS_PORT, NAS_PATH, SSH_KEY
#   3. CLI flags: --user=<user> --host=<host> --port=<port> --path=<path>
#
# Usage:
#   bash scripts/deploy-nas.sh                     # Default build deploy (uses ~/.ssh/nas if present)
#   bash scripts/deploy-nas.sh --pull              # Pull prebuilt GHCR images using docker-compose.nas.yml
#   bash scripts/deploy-nas.sh --pull --tag=sha-ab # Pull a specific GHCR image tag
#   bash scripts/deploy-nas.sh --with-env          # Deploy and sync local .env to NAS
#   bash scripts/deploy-nas.sh -i ~/.ssh/custom_key# Custom SSH key
# ==============================================================================

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Load optional gitignored local deployment config before reading defaults/flags
for DEPLOY_ENV_FILE in "${REPO_ROOT}/.env.deploy" "${REPO_ROOT}/scripts/.deploy-nas.env"; do
  if [ -f "$DEPLOY_ENV_FILE" ]; then
    set -a
    # shellcheck disable=SC1090
    source "$DEPLOY_ENV_FILE"
    set +a
    break
  fi
done

# ------------------------------------------------------------------------------
# Configuration
# ------------------------------------------------------------------------------
NAS_USER="${NAS_USER:-}"
NAS_HOST="${NAS_HOST:-}"
NAS_PORT="${NAS_PORT:-22}"
NAS_PATH="${NAS_PATH:-/volume1/docker/stacks/lunaria}"

# Auto-detect ~/.ssh/nas if no identity key is specified
DEFAULT_KEY=""
if [ -f "$HOME/.ssh/nas" ]; then
  DEFAULT_KEY="$HOME/.ssh/nas"
fi
SSH_KEY="${SSH_KEY:-$DEFAULT_KEY}"

SYNC_ENV=false
PULL_MODE=false
IMAGE_TAG="${LUNARIA_IMAGE_TAG:-latest}"

while [ $# -gt 0 ]; do
  case "$1" in
    --with-env)
      SYNC_ENV=true
      shift
      ;;
    --pull)
      PULL_MODE=true
      shift
      ;;
    --tag=*)
      IMAGE_TAG="${1#*=}"
      shift
      ;;
    -i)
      shift
      SSH_KEY="$1"
      shift
      ;;
    -i=*|--identity=*)
      SSH_KEY="${1#*=}"
      shift
      ;;
    --user=*)
      NAS_USER="${1#*=}"
      shift
      ;;
    --host=*)
      NAS_HOST="${1#*=}"
      shift
      ;;
    --port=*)
      NAS_PORT="${1#*=}"
      shift
      ;;
    --path=*)
      NAS_PATH="${1#*=}"
      shift
      ;;
    -h|--help)
      echo "Usage: $0 [--pull] [--tag=<tag>] [--with-env] [-i <key> | --identity=<key>] [--user=<user>] [--host=<host>] [--port=<port>] [--path=<path>]"
      exit 0
      ;;
    *)
      echo "Unknown option: $1"
      exit 1
      ;;
  esac
done

if [ -z "${NAS_USER}" ] || [ -z "${NAS_HOST}" ]; then
  echo "❌ Error: NAS_USER and NAS_HOST must be set." >&2
  echo "   Set them in .env.deploy (gitignored), as environment variables, or pass --user=<user> --host=<host>." >&2
  exit 1
fi

if ! [[ "$IMAGE_TAG" =~ ^[a-zA-Z0-9._-]+$ ]]; then
  echo "❌ Error: Invalid image tag '${IMAGE_TAG}'." >&2
  exit 1
fi

printf -v REMOTE_NAS_PATH '%q' "$NAS_PATH"
printf -v REMOTE_IMAGE_TAG '%q' "$IMAGE_TAG"

SSH_OPTS=(-p "${NAS_PORT}" -o StrictHostKeyChecking=accept-new)
if [ -n "${SSH_KEY}" ] && [ -f "${SSH_KEY}" ]; then
  SSH_OPTS+=(-i "${SSH_KEY}" -o IdentitiesOnly=yes)
fi

echo "========================================================"
echo " Lunaria Deployment -> Dockge NAS Stack"
echo " Target: ${NAS_USER}@${NAS_HOST}:${NAS_PATH}"
if [ -n "${SSH_KEY}" ]; then
  echo " SSH Key: ${SSH_KEY}"
fi
echo "========================================================"

# ------------------------------------------------------------------------------
# 1. Connectivity Check
# ------------------------------------------------------------------------------
echo "📡 Testing SSH connectivity to ${NAS_USER}@${NAS_HOST}..."
if ! ssh "${SSH_OPTS[@]}" -o BatchMode=yes -o ConnectTimeout=5 "${NAS_USER}@${NAS_HOST}" 'echo "Connected as $(whoami)"'; then
  echo "❌ Error: Could not connect to ${NAS_USER}@${NAS_HOST}."
  exit 1
fi

# ------------------------------------------------------------------------------
# 2. Ensure Stack Directory on NAS
# ------------------------------------------------------------------------------
echo "📁 Ensuring remote stack directory: ${NAS_PATH}..."
ssh "${SSH_OPTS[@]}" "${NAS_USER}@${NAS_HOST}" "mkdir -p ${REMOTE_NAS_PATH}"

# ------------------------------------------------------------------------------
# 3. Stream & Synchronize Files to NAS
# (Uses tar streaming to bypass Synology DSM custom rsync permission limitations)
# ------------------------------------------------------------------------------
if [ "$PULL_MODE" = true ]; then
  if [ ! -f "${REPO_ROOT}/docker-compose.nas.yml" ]; then
    echo "❌ Error: docker-compose.nas.yml not found in ${REPO_ROOT}." >&2
    exit 1
  fi

  echo "📦 Syncing docker-compose.nas.yml -> ${NAS_PATH}/compose.yaml..."
  ssh "${SSH_OPTS[@]}" "${NAS_USER}@${NAS_HOST}" "cat > ${REMOTE_NAS_PATH}/compose.yaml" < "${REPO_ROOT}/docker-compose.nas.yml"

  if [ "$SYNC_ENV" = true ]; then
    echo "⚠️  --with-env flag passed: Syncing local .env to NAS"
    ssh "${SSH_OPTS[@]}" "${NAS_USER}@${NAS_HOST}" "cat > ${REMOTE_NAS_PATH}/.env" < "${REPO_ROOT}/.env"
  else
    echo "🔒 Preserving remote .env on NAS (pass --with-env to overwrite)"
  fi

  echo "✅ Compose file synced."

  echo "🚀 Pulling GHCR images (tag: ${IMAGE_TAG}) and launching containers on NAS..."
  ssh "${SSH_OPTS[@]}" "${NAS_USER}@${NAS_HOST}" "
    cd ${REMOTE_NAS_PATH}

    if [ ! -f .env ]; then
      printf '❌ Error: No .env file found in %s!\n' ${REMOTE_NAS_PATH} >&2
      printf '   Create %s/.env with production credentials (or pass --with-env) before deploying.\n' ${REMOTE_NAS_PATH} >&2
      exit 1
    fi

    LUNARIA_IMAGE_TAG=${REMOTE_IMAGE_TAG} docker compose -f compose.yaml pull
    LUNARIA_IMAGE_TAG=${REMOTE_IMAGE_TAG} docker compose -f compose.yaml up -d --remove-orphans
    echo ''
    echo '📊 Container Status:'
    docker compose -f compose.yaml ps
  "
else
  echo "📦 Packaging and streaming Lunaria files to ${NAS_PATH}..."

  TAR_EXCLUDES=(
    --exclude='node_modules'
    --exclude='.git'
    --exclude='.turbo'
    --exclude='.next'
    --exclude='dist'
    --exclude='tests'
    --exclude='*.log'
    --exclude='.env.local'
    --exclude='.env.*.local'
    --exclude='.env.*'
    --exclude='*.env'
  )

  if [ "$SYNC_ENV" = false ]; then
    TAR_EXCLUDES+=(--exclude='.env')
    echo "🔒 Preserving remote .env on NAS (pass --with-env to overwrite)"
  else
    echo "⚠️  --with-env flag passed: Syncing local .env to NAS"
  fi

  tar -czf - \
    "${TAR_EXCLUDES[@]}" \
    -C "${REPO_ROOT}" . \
    | ssh "${SSH_OPTS[@]}" "${NAS_USER}@${NAS_HOST}" "tar -xzf - -C ${REMOTE_NAS_PATH}"

  echo "✅ Files successfully transferred."

  if [ -f "${REPO_ROOT}/docker-compose.nas.yml" ]; then
    echo "📦 Syncing docker-compose.nas.yml -> ${NAS_PATH}/compose.yaml..."
    ssh "${SSH_OPTS[@]}" "${NAS_USER}@${NAS_HOST}" "cat > ${REMOTE_NAS_PATH}/compose.yaml" < "${REPO_ROOT}/docker-compose.nas.yml"
  fi

  # ------------------------------------------------------------------------------
  # 4. Trigger Docker Build & Compose Up on NAS
  # ------------------------------------------------------------------------------
  echo "🚀 Building and launching containers on NAS via Docker Compose..."

  ssh "${SSH_OPTS[@]}" "${NAS_USER}@${NAS_HOST}" "
    cd ${REMOTE_NAS_PATH}

    if [ ! -f .env ]; then
      printf '❌ Error: No .env file found in %s!\n' ${REMOTE_NAS_PATH} >&2
      printf '   Create %s/.env with production credentials (or pass --with-env) before deploying.\n' ${REMOTE_NAS_PATH} >&2
      exit 1
    fi

    docker compose -f docker-compose.yml build
    if [ -f compose.yaml ]; then
      docker compose -f compose.yaml up -d --remove-orphans
      echo ''
      echo '📊 Container Status:'
      docker compose -f compose.yaml ps
    else
      docker compose -f docker-compose.yml up -d --remove-orphans
      echo ''
      echo '📊 Container Status:'
      docker compose -f docker-compose.yml ps
    fi
  "
fi

echo "========================================================"
echo "🎉 Deployment complete!"
echo "   Dockge Stack Location: ${NAS_PATH}"
echo "   Access your stack in the Dockge Web UI on your NAS."
echo "========================================================"
