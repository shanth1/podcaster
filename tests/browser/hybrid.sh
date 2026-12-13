#!/bin/sh
set -eu
. infrastructure/mvp/address.sh
mkdir -p tmp
dir=$(mktemp -d "$PWD/tmp/hybrid.XXXXXX")
export HYBRID_DIR="$dir"
mkdir "$dir/tls"
sed 's/17880/7880/g;s/17881/19881/g;s/17882/19882/g' infrastructure/mvp/livekit.local.yaml > "$dir/livekit.yaml"
sed 's/} {$/} {\
    tls \/tls\/cert.pem \/tls\/key.pem/' infrastructure/mvp/Caddyfile > "$dir/Caddyfile"
openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -x509 -days 1 \
  -subj "/CN=Podcaster test" -addext "subjectAltName=DNS:localhost" \
  -keyout "$dir/tls/key.pem" -out "$dir/tls/cert.pem"
export WEB_DOMAIN=localhost:19443 RTC_DOMAIN=localhost:19444
export RENDER_SIGNAL_URL=ws://127.0.0.1:19880
export STUDIO_KEY="$(openssl rand -hex 32)" WATCH_KEY="$(openssl rand -hex 32)"
export LIVEKIT_SECRET="$(openssl rand -hex 32)" WORKER_KEY="$(openssl rand -hex 32)"
export WORKER_URL="https://$WEB_DOMAIN" WORKER_CA_FILE="$dir/tls/cert.pem"
export MVP_URL="$WORKER_URL"
export LAN_TEST_SPKI="$(openssl x509 -in "$WORKER_CA_FILE" -pubkey -noout | openssl pkey -pubin -outform DER | openssl dgst -sha256 -binary | openssl base64)"
compose() {
  docker compose -p "podcaster-hybrid-$$" -f infrastructure/mvp/server.yaml -f tests/browser/hybrid.yaml "$@"
}
cleanup() {
  if [ -n "${worker:-}" ]; then
    kill "$worker" 2>/dev/null || true
    wait "$worker" || true
  fi
  compose down
}
trap cleanup EXIT
compose up -d --build web livekit caddy
curl --noproxy '*' --cacert "$WORKER_CA_FILE" --retry 15 --retry-all-errors --retry-delay 1 -fsS "$MVP_URL/healthz" || { compose logs --tail=10 caddy; exit 1; }
bin/station-render >"$dir/worker.log" 2>&1 &
worker=$!
python3 tests/browser/mvp.py
if [ -n "${BEVY_RENDERER:-}" ]; then
  grep 'Bevy renderer' "$dir/worker.log"
  if grep 'using CPU grid' "$dir/worker.log"; then exit 1; fi
fi
