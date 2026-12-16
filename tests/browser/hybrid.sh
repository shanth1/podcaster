#!/bin/sh
set -eu
. scripts/address.sh
mkdir -p tmp
dir=$(mktemp -d "$PWD/tmp/hybrid.XXXXXX")
export HYBRID_DIR="$dir"
mkdir "$dir/tls"
sed 's/17880/7880/g;s/17881/19881/g;s/17882/19882/g' infrastructure/livekit.local.yaml > "$dir/livekit.yaml"
sed 's/} {$/} {\
    tls \/tls\/cert.pem \/tls\/key.pem/' infrastructure/Caddyfile > "$dir/Caddyfile"
openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -x509 -days 1 \
  -subj "/CN=Podcaster test" -addext "subjectAltName=DNS:localhost" \
  -keyout "$dir/tls/key.pem" -out "$dir/tls/cert.pem"
export WEB_DOMAIN=localhost:19443 RTC_DOMAIN=localhost:19444
services="web livekit caddy"
if [ "${SERVER_RENDER:-0}" = 1 ]; then
  export RENDER_SIGNAL_URL=ws://livekit:7880
  services="$services render"
else
  export RENDER_SIGNAL_URL=ws://127.0.0.1:19880
fi
export STUDIO_KEY="$(openssl rand -hex 32)" WATCH_KEY="$(openssl rand -hex 32)"
export LIVEKIT_SECRET="$(openssl rand -hex 32)" WORKER_KEY="$(openssl rand -hex 32)"
export WORKER_URL="https://$WEB_DOMAIN" WORKER_CA_FILE="$dir/tls/cert.pem"
export STATION_URL="$WORKER_URL"
export LAN_TEST_SPKI="$(openssl x509 -in "$WORKER_CA_FILE" -pubkey -noout | openssl pkey -pubin -outform DER | openssl dgst -sha256 -binary | openssl base64)"
compose() {
  docker compose -p "podcaster-hybrid-$$" -f infrastructure/server.yaml -f tests/browser/hybrid.yaml "$@"
}
cleanup() {
  if [ -n "${worker:-}" ]; then
    kill "$worker" 2>/dev/null || true
    wait "$worker" || true
  fi
  compose down
}
trap cleanup EXIT
compose up -d --build $services
curl --noproxy '*' --cacert "$WORKER_CA_FILE" --retry 15 --retry-all-errors --retry-delay 1 -fsS "$STATION_URL/healthz" || { compose logs --tail=10 caddy; exit 1; }
SSL_CERT_FILE="$WORKER_CA_FILE" python3 - <<'CHECK'
import os
from scripts.remote import idle, wait_ready

wait_ready(os.environ['STATION_URL'], 'https://' + os.environ['RTC_DOMAIN'] + '/')
idle(os.environ['STATION_URL'], os.environ['STUDIO_KEY'])
CHECK
if [ "${SERVER_RENDER:-0}" != 1 ]; then
  bin/station-render >"$dir/worker.log" 2>&1 &
  worker=$!
fi
python3 tests/browser/station.py
if [ -n "${worker:-}" ] && [ -n "${BEVY_RENDERER:-}" ]; then
  grep 'Bevy renderer' "$dir/worker.log"
  if grep 'using CPU grid' "$dir/worker.log"; then exit 1; fi
fi
