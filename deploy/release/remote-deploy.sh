#!/usr/bin/env bash
#
# Release one signed image to one environment on the Contabo host, with
# automatic rollback. Run by .github/workflows/pipeline.yml over SSH:
#
#   ssh deploy@host 'bash -s' -- <env> <image@digest> <migrator@digest> < remote-deploy.sh
#
# with the registry token on stdin's first line (never in argv, never in a
# file). Can also be run by hand on the host for a manual rollback:
#
#   sudo -u deploy /opt/myvow/remote-deploy.sh production --rollback
#
# What it does, in order -- and the first failure stops it:
#
#   1. Verifies the image's cosign signature against this repository's GitHub
#      Actions identity. An unsigned or foreign image is never started.
#   2. Pulls the app and migrator images by digest (immutable, unlike a tag).
#   3. Runs `prisma migrate deploy` from the migrator image.
#   4. Starts the new container beside nothing -- single host, single
#      container -- after recording the one it replaces.
#   5. Polls /api/health?deep=1 for up to 90 seconds. Healthy: done. Not
#      healthy: stops it, restarts the previous image, exits 1 so the
#      pipeline goes red.
#
# Migrations are forward-only (Prisma has no down migrations), so a rollback
# restores the previous CODE against the NEW schema. That is safe only while
# every migration is additive -- see docs/schema-changes.md, which already
# requires expand-then-contract. A destructive migration needs a manual
# release, not this script.
#
# Host layout (created once by hand, see docs/ci-cd.md):
#   /etc/myvow/<env>.env           app secrets, mode 600, owner deploy
#   /opt/myvow/<env>/current       image ref now serving
#   /opt/myvow/<env>/previous      image ref it replaced
#   reverse proxy (nginx/caddy)    staging -> 127.0.0.1:3100, production -> 127.0.0.1:3000

set -euo pipefail

ENVIRONMENT="${1:?environment (staging|production)}"
IMAGE="${2:-}"
MIGRATOR="${3:-}"

case "$ENVIRONMENT" in
  staging)    PORT=3100 ;;
  production) PORT=3000 ;;
  *) echo "unknown environment: $ENVIRONMENT" >&2; exit 2 ;;
esac

STATE_DIR="/opt/myvow/$ENVIRONMENT"
ENV_FILE="/etc/myvow/$ENVIRONMENT.env"
CONTAINER="myvow-$ENVIRONMENT"
REPO_IDENTITY="${COSIGN_IDENTITY_REGEXP:-^https://github.com/nicefacer/myvow/\.github/workflows/pipeline\.yml@refs/heads/main$}"
OIDC_ISSUER="https://token.actions.githubusercontent.com"

mkdir -p "$STATE_DIR"
[ -r "$ENV_FILE" ] || { echo "missing $ENV_FILE" >&2; exit 2; }

log() { printf '[%s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }

start_container() {
  local ref="$1"
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  docker run -d --name "$CONTAINER" \
    --restart unless-stopped \
    --env-file "$ENV_FILE" \
    -p "127.0.0.1:$PORT:3000" \
    --security-opt no-new-privileges \
    --memory 2g --cpus 2 \
    "$ref" >/dev/null
}

healthy() {
  local _
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 5 "http://127.0.0.1:$PORT/api/health?deep=1" >/dev/null 2>&1; then
      return 0
    fi
    sleep 3
  done
  return 1
}

# --- manual rollback -------------------------------------------------------
if [ "$IMAGE" = "--rollback" ]; then
  PREV="$(cat "$STATE_DIR/previous" 2>/dev/null || true)"
  [ -n "$PREV" ] || { echo "no previous release recorded" >&2; exit 1; }
  log "rolling $ENVIRONMENT back to $PREV"
  start_container "$PREV"
  healthy || { echo "previous release is not healthy either -- page someone" >&2; exit 1; }
  cp "$STATE_DIR/current" "$STATE_DIR/previous"
  echo "$PREV" > "$STATE_DIR/current"
  log "rolled back"
  exit 0
fi

[ -n "$IMAGE" ] && [ -n "$MIGRATOR" ] || { echo "usage: $0 <env> <image@digest> <migrator@digest>" >&2; exit 2; }

# --- registry login with the short-lived job token from stdin --------------
read -r REGISTRY_TOKEN || true
if [ -n "${REGISTRY_TOKEN:-}" ]; then
  printf '%s' "$REGISTRY_TOKEN" | docker login ghcr.io -u "${REGISTRY_USER:-github-actions}" --password-stdin >/dev/null
fi

# --- 1. signature ----------------------------------------------------------
log "verifying signature of $IMAGE"
cosign verify "$IMAGE" \
  --certificate-identity-regexp "$REPO_IDENTITY" \
  --certificate-oidc-issuer "$OIDC_ISSUER" >/dev/null
cosign verify "$MIGRATOR" \
  --certificate-identity-regexp "$REPO_IDENTITY" \
  --certificate-oidc-issuer "$OIDC_ISSUER" >/dev/null

# --- 2. pull ---------------------------------------------------------------
log "pulling"
docker pull -q "$IMAGE" >/dev/null
docker pull -q "$MIGRATOR" >/dev/null

# --- 3. migrate ------------------------------------------------------------
log "applying migrations"
docker run --rm --env-file "$ENV_FILE" "$MIGRATOR"

# --- 4. swap ---------------------------------------------------------------
CURRENT="$(cat "$STATE_DIR/current" 2>/dev/null || true)"
log "starting $IMAGE (replacing ${CURRENT:-nothing})"
start_container "$IMAGE"

# --- 5. health gate, rollback on failure -----------------------------------
if healthy; then
  [ -n "$CURRENT" ] && echo "$CURRENT" > "$STATE_DIR/previous"
  echo "$IMAGE" > "$STATE_DIR/current"
  docker logout ghcr.io >/dev/null 2>&1 || true
  log "healthy -- $ENVIRONMENT is on $IMAGE"
  exit 0
fi

log "health check failed -- rolling back"
docker logs --tail 80 "$CONTAINER" >&2 || true
if [ -n "$CURRENT" ]; then
  start_container "$CURRENT"
  if healthy; then log "rolled back to $CURRENT"; else log "ROLLBACK ALSO UNHEALTHY -- page someone"; fi
else
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  log "no previous release to roll back to"
fi
docker logout ghcr.io >/dev/null 2>&1 || true
exit 1
