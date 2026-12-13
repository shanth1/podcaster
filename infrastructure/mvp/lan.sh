#!/bin/sh
set -eu
profile=lan
. infrastructure/mvp/process.sh
umask 077

compose() {
  docker compose -f infrastructure/mvp/lan.yaml "$@"
}
export LIVEKIT_SECRET="$(openssl rand -hex 32)"
if [ "${1:-}" = down ]; then
  export MVP_MEDIA_IP=127.0.0.1
  stop_station
  compose down
  exit
fi
. infrastructure/mvp/address.sh
if ! printf '%s\n' "$MVP_MEDIA_IP" | awk -F. 'NF==4 && ($1==10 || ($1==172 && $2>=16 && $2<=31) || ($1==192 && $2==168)) {for(i=1;i<=4;i++) if($i !~ /^[0-9]+$/ || $i>255) exit 1; ok=1} END{if(!ok)exit 1}'; then
  echo 'Set MVP_MEDIA_IP to the private IPv4 address of the Wi-Fi or Ethernet interface.' >&2
  exit 1
fi
addr="$MVP_MEDIA_IP:${LAN_PORT:-8443}"
dir="tmp/lan/$MVP_MEDIA_IP"
info() {
  echo "Studio   https://$addr/studio"
  echo "Viewer   https://$addr/watch"
  echo "Keys     $dir/studio.txt and $dir/watch.txt"
  echo "CA       $dir/podcaster-ca.crt"
  if [ -f "$dir/podcaster-ca.crt" ]; then
    openssl x509 -noout -fingerprint -sha256 -in "$dir/podcaster-ca.crt"
  fi
}
if [ "${1:-}" = info ]; then
  info
  exit
fi
if station_running || curl --noproxy '*' -ks --max-time 2 -o /dev/null "https://$addr/healthz"; then
  info
  echo "Stop the running LAN station before restarting." >&2
  exit 1
fi
mkdir -p "$dir"
for role in studio watch; do
  if [ ! -s "$dir/$role.txt" ]; then
    openssl rand -hex 16 > "$dir/$role.txt"
  fi
done
export STUDIO_KEY="$(cat "$dir/studio.txt")"
export WATCH_KEY="$(cat "$dir/watch.txt")"
export LIVEKIT_URL="wss://$addr"
export LIVEKIT_API=http://127.0.0.1:18880
export RENDER_SIGNAL_URL=ws://127.0.0.1:18880
compose up -d --wait
curl -fsS --retry 10 --retry-all-errors --retry-delay 1 --max-time 3 "$LIVEKIT_API/" >/dev/null
info
run_station -lan "$dir" -worker bin/station-render -rpc 127.0.0.1:0 -addr "$addr" -web frontend/apps/station/dist
