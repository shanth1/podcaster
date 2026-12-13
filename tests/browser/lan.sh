#!/bin/sh
set -eu
. infrastructure/mvp/address.sh
dir="tmp/lan/$MVP_MEDIA_IP"
export MVP_URL="https://$MVP_MEDIA_IP:${LAN_PORT:-8443}"
curl --noproxy '*' --cacert "$dir/podcaster-ca.crt" -fsS "$MVP_URL/healthz"
export STUDIO_KEY="$(cat "$dir/studio.txt")"
export WATCH_KEY="$(cat "$dir/watch.txt")"
export LAN_TEST_SPKI="$(openssl x509 -in "$dir/server.pem" -pubkey -noout | openssl pkey -pubin -outform DER | openssl dgst -sha256 -binary | openssl base64)"
python3 tests/browser/mvp.py
