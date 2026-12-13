#!/bin/sh
set -eu

export LIVEKIT_SECRET="$(openssl rand -hex 32)"
compose() {
  docker compose -f infrastructure/mvp/local.yaml "$@"
}

if [ "${1:-}" = down ]; then
  export MVP_MEDIA_IP=127.0.0.1
  compose down
  exit
fi
if curl -s --max-time 2 --output /dev/null "http://127.0.0.1:${MVP_PORT:-8090}/healthz"; then
  echo "Port ${MVP_PORT:-8090} is already in use. Stop the running station before restarting LiveKit." >&2
  exit 1
fi
if [ -z "${MVP_MEDIA_IP:-}" ]; then
  case "$(uname -s)" in
    Darwin)
      for nic in $(route -n get default | awk '/interface:/{print $2}') $(ifconfig -l); do
        case "$nic" in
          en[0-9]*) MVP_MEDIA_IP=$(ipconfig getifaddr "$nic" 2>/dev/null || true)
            if [ -n "$MVP_MEDIA_IP" ]; then break; fi ;;
        esac
      done ;;
    Linux) MVP_MEDIA_IP=$(ip -4 route get 192.0.2.1 | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}') ;;
  esac
fi
export MVP_MEDIA_IP="${MVP_MEDIA_IP:?Set MVP_MEDIA_IP to the host LAN IPv4 address}"
compose up -d --wait
curl -fsS --retry 10 --retry-all-errors --retry-delay 1 --max-time 3 http://127.0.0.1:17880/ >/dev/null
exec bin/station-mvp -worker bin/station-render -rpc 127.0.0.1:0 -addr "127.0.0.1:${MVP_PORT:-8090}" -web frontend/apps/station/dist
