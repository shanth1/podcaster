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
