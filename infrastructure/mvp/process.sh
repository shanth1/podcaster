# A profile has one LiveKit container and one foreground station process.
pidfile="tmp/station-$profile.pid"
station="$PWD/bin/station-mvp"
station_running() {
  [ -f "$pidfile" ] || return 1
  pid=$(cat "$pidfile")
  case "$pid" in ''|*[!0-9]*) return 1 ;; esac
  command_line=$(ps -ww -p "$pid" -o command= 2>/dev/null) || return 1
  case "$profile:$command_line" in
    lan:"$station -lan "*|mvp:"$station -worker "*) return 0 ;;
    *) return 1 ;;
  esac
}

stop_station() {
  if station_running; then
    kill -TERM "$pid"
    for second in 1 2 3 4 5 6 7; do
      station_running || return 0
      sleep 1
    done
    echo "Station is still shutting down. Retry after it stops." >&2
    return 1
  fi
}

run_station() {
  mkdir -p tmp
  echo "$$" > "$pidfile"
  exec "$station" "$@"
}
