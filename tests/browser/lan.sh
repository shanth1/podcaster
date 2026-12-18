#!/bin/sh
set -eu
. scripts/address.sh
dir="data/certificates/$STATION_MEDIA_IP"
export STATION_URL="${STATION_URL:-https://$STATION_MEDIA_IP:${LAN_PORT:-8443}}"
curl --noproxy '*' --cacert "$dir/podcaster-ca.crt" -fsS "$STATION_URL/healthz"
export STUDIO_KEY="$(cat "data/access/studio")"
export WATCH_KEY="$(cat "data/access/watch")"
export LAN_TEST_SPKI="$(openssl x509 -in "$dir/server.pem" -pubkey -noout | openssl pkey -pubin -outform DER | openssl dgst -sha256 -binary | openssl base64)"
export SSL_CERT_FILE="$dir/podcaster-ca.crt"
python3 tests/browser/devices.py
python3 tests/browser/station.py
