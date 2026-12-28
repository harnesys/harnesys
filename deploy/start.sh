#!/bin/sh
# PID-1 supervisor for the unified image.
# HARNESYS_WEB_ENABLED=false -> host API only; otherwise host + web together.
# On SIGTERM/SIGINT, forward SIGTERM to both children, wait for clean drain, and exit 0.
# If either child exits unexpectedly, stop and wait for the survivor, then exit 1 so Docker restarts cleanly.

set -eu

if [ "${HARNESYS_WEB_ENABLED:-true}" = "false" ]; then
  exec bun apps/server/src/main.ts
fi

STOPPING=0
HOST_PID=""
WEB_PID=""
SLEEP_PID=""

shutdown() {
  if [ "$STOPPING" -eq 1 ]; then
    return
  fi
  STOPPING=1
  trap '' TERM INT
  if [ -n "$SLEEP_PID" ]; then
    kill "$SLEEP_PID" 2>/dev/null || true
    wait "$SLEEP_PID" 2>/dev/null || true
  fi
  if [ -n "$WEB_PID" ]; then
    kill -TERM "$WEB_PID" 2>/dev/null || true
  fi
  if [ -n "$HOST_PID" ]; then
    kill -TERM "$HOST_PID" 2>/dev/null || true
  fi
  if [ -n "$WEB_PID" ]; then
    wait "$WEB_PID" 2>/dev/null || true
  fi
  if [ -n "$HOST_PID" ]; then
    wait "$HOST_PID" 2>/dev/null || true
  fi
  exit 0
}

scrub_secret_env() {
  unset DATABASE_URL \
    NPM_TOKEN \
    OWNER_PASSWORD \
    POSTGRES_PASSWORD \
    TAURI_SIGNING_PRIVATE_KEY \
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD \
    TELEGRAM_API_HASH
  for key in $(env | sed -n 's/^\(HARNESYS_[A-Z0-9_]*\)=.*/\1/p'); do
    case "$key" in
      *_KEY|*_SECRET|*_TOKEN|*_PASSWORD)
        unset "$key"
        ;;
    esac
  done
}

trap 'shutdown' TERM INT

bun apps/server/src/main.ts &
HOST_PID=$!
scrub_secret_env
env -u DATABASE_URL \
  -u NPM_TOKEN \
  -u OWNER_PASSWORD \
  -u POSTGRES_PASSWORD \
  -u TAURI_SIGNING_PRIVATE_KEY \
  -u TAURI_SIGNING_PRIVATE_KEY_PASSWORD \
  -u TELEGRAM_API_HASH \
  -u HARNESYS_MASTER_KEY \
  bun apps/webui/server/index.ts &
WEB_PID=$!

while [ "$STOPPING" -eq 0 ] && kill -0 "$HOST_PID" 2>/dev/null && kill -0 "$WEB_PID" 2>/dev/null; do
  sleep 1 &
  SLEEP_PID=$!
  wait "$SLEEP_PID" 2>/dev/null || true
  SLEEP_PID=""
done

if [ "$STOPPING" -eq 1 ]; then
  exit 0
fi

trap '' TERM INT
kill -TERM "$WEB_PID" "$HOST_PID" 2>/dev/null || true
wait "$WEB_PID" 2>/dev/null || true
wait "$HOST_PID" 2>/dev/null || true
exit 1
