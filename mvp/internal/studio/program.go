package studio

import (
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/httpapi"
	"github.com/shanth1/podcaster/station/mvp/internal/program"
)

func (s *Server) start(w http.ResponseWriter, r *http.Request) {
	key := r.Header.Get("Idempotency-Key")
	if len(key) == 0 || len(key) > 128 {
		httpapi.Error(w, 400, "invalid_key")
		return
	}
	s.mu.Lock()
	mix, _, _ := s.bus.Snapshot()
	st, err := s.runs.Start(s.cfg.Room, mix.Scene, key)
	s.mu.Unlock()
	if err != nil || st.Phase != broadcast.Starting && st.Phase != broadcast.Live {
		httpapi.Error(w, 409, "occupied")
		return
	}
	httpapi.JSON(w, 202, st)
}

func (s *Server) stop(w http.ResponseWriter, r *http.Request) {
	st, err := s.runs.Stop(s.cfg.Room, r.PathValue("run"))
	if err != nil {
		httpapi.Error(w, 409, "stale_run")
		return
	}
	httpapi.JSON(w, 202, st)
}

func (s *Server) mix(w http.ResponseWriter, r *http.Request) {
	var input program.Mix
	if !httpapi.Decode(w, r, &input) {
		return
	}
	if !s.bus.Configure(input) {
		httpapi.Error(w, 409, "invalid_mix")
		return
	}
	s.desk(w, r)
}

func (s *Server) desk(w http.ResponseWriter, r *http.Request) {
	m, v, state := s.bus.Snapshot()
	httpapi.JSON(w, 200, map[string]any{"mix": m, "viewers": v, "record": state, "call": s.call.Load()})
}

func (s *Server) record(w http.ResponseWriter, r *http.Request) {
	var input struct{ Start bool }
	if !httpapi.Decode(w, r, &input) {
		return
	}
	if !s.bus.Record(r.PathValue("run"), input.Start) {
		httpapi.Error(w, 409, "stale_run")
		return
	}
	s.desk(w, r)
}

func (s *Server) download(w http.ResponseWriter, r *http.Request) {
	path := s.bus.File()
	if path == "" {
		httpapi.Error(w, 404, "no_file")
		return
	}
	w.Header().Set("Content-Disposition", "attachment; filename=podcaster.ts")
	w.Header().Set("Content-Type", "video/mp2t")
	http.ServeFile(w, r, path)
}

func (s *Server) program(w http.ResponseWriter, r *http.Request) {
	run := r.PathValue("run")
	st, _, _ := s.runs.Snapshot(s.cfg.Room)
	if st.Phase != broadcast.Live || st.RunID != run {
		httpapi.Error(w, 404, "offline")
		return
	}
	data, typ := s.bus.Read(run, r.PathValue("name"))
	if data == nil {
		httpapi.Error(w, 404, "no_segment")
		return
	}
	w.Header().Set("Content-Type", typ)
	w.Write(data)
}

func (s *Server) presence(w http.ResponseWriter, r *http.Request) {
	var input struct {
		ID, Run string
		Active  bool
	}
	if !httpapi.Decode(w, r, &input) {
		return
	}
	s.bus.Presence(input.ID, input.Run, input.Active)
	w.WriteHeader(204)
}

type limiter struct {
	mu     sync.Mutex
	epoch  int64
	counts map[string]int
}

func (l *limiter) allow(r *http.Request, proxied bool, at time.Time) bool {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	if proxied {
		parts := strings.Split(r.Header.Get("X-Forwarded-For"), ",")
		if ip := net.ParseIP(strings.TrimSpace(parts[len(parts)-1])); ip != nil {
			host = ip.String()
		}
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	now := at.Unix() / 5
	if l.counts == nil || l.epoch != now {
		l.counts = map[string]int{}
		l.epoch = now
	}
	if len(l.counts) >= 4096 || l.counts[host] >= 8 {
		return false
	}
	l.counts[host]++
	return true
}
