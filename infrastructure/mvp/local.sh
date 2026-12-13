#!/bin/sh
set -eu
profile=mvp
. infrastructure/mvp/process.sh

export LIVEKIT_SECRET="$(openssl rand -hex 32)"
compose() {
  docker compose -f infrastructure/mvp/local.yaml "$@"
}

if [ "${1:-}" = down ]; then
  export MVP_MEDIA_IP=127.0.0.1
  stop_station
  compose down
  exit
fi
if station_running || curl -s --max-time 2 --output /dev/null "http://127.0.0.1:${MVP_PORT:-8090}/healthz"; then
  echo "Port ${MVP_PORT:-8090} is already in use. Stop the running station before restarting LiveKit." >&2
  exit 1
fi
. infrastructure/mvp/address.sh
compose up -d --wait
curl -fsS --retry 10 --retry-all-errors --retry-delay 1 --max-time 3 http://127.0.0.1:17880/ >/dev/null
run_station -worker bin/station-render -rpc 127.0.0.1:0 -addr "127.0.0.1:${MVP_PORT:-8090}" -web frontend/apps/station/dist
