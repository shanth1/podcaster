package studio

import (
	"mime"
	"net"
	"net/http"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/httpapi"
	"github.com/shanth1/podcaster/station/internal/program"
	"github.com/shanth1/podcaster/station/internal/scenes"
	"github.com/shanth1/podcaster/station/internal/video"
)

type startOptions struct {
	Empty bool `json:"empty"`
}

func decodeStartOptions(w http.ResponseWriter, r *http.Request) (startOptions, bool) {
	var input startOptions
	if r.ContentLength == 0 {
		return input, true
	}
	return input, httpapi.Decode(w, r, &input)
}

func commandKey(w http.ResponseWriter, r *http.Request) (string, bool) {
	key := r.Header.Get("Idempotency-Key")
	if len(key) == 0 || len(key) > 128 {
		httpapi.Error(w, 400, "invalid_key")
		return "", false
	}
	return key, true
}

func (s *Server) start(w http.ResponseWriter, r *http.Request) {
	key, ok := commandKey(w, r)
	if !ok {
		return
	}
	input, ok := decodeStartOptions(w, r)
	if !ok {
		return
	}
	s.changes.Lock()
	defer s.changes.Unlock()
	current, _, _ := s.runs.Snapshot(s.cfg.Room)
	var st broadcast.State
	var err error
	if current.Phase == broadcast.Preparing || current.Phase == broadcast.Ready {
		st, err = s.runs.Publish(s.cfg.Room, current.RunID)
	} else {
		if s.bus.RendererStatus() != "healthy" {
			httpapi.Error(w, 503, "renderer_unavailable")
			return
		}
		mix, _, _ := s.bus.Snapshot()
		st, err = s.runs.StartWithOptions(s.cfg.Room, mix.Scene, key, input.Empty)
	}
	if err != nil || st.Phase != broadcast.Starting && st.Phase != broadcast.Live {
		httpapi.Error(w, 409, "occupied")
		return
	}
	httpapi.JSON(w, 202, st)
}

func (s *Server) prepare(w http.ResponseWriter, r *http.Request) {
	key, ok := commandKey(w, r)
	if !ok {
		return
	}
	input, ok := decodeStartOptions(w, r)
	if !ok {
		return
	}
	s.changes.Lock()
	defer s.changes.Unlock()
	if s.bus.RendererStatus() != "healthy" {
		httpapi.Error(w, 503, "renderer_unavailable")
		return
	}
	mix, _, _ := s.bus.Snapshot()
	st, err := s.runs.Prepare(s.cfg.Room, mix.Scene, key, input.Empty)
	if err != nil || st.Phase != broadcast.Preparing && st.Phase != broadcast.Ready {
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
	s.changes.Lock()
	defer s.changes.Unlock()
	current, _, _ := s.bus.Snapshot()
	state, _, _ := s.runs.Snapshot(s.cfg.Room)
	changingEngine := input.Engine != "" && current.Engine != input.Engine
	active := state.Phase != broadcast.Idle && state.Phase != broadcast.Ended && state.Phase != broadcast.Failed
	if (changingEngine && active) || !s.bus.Configure(input) {
		httpapi.Error(w, 409, "invalid_mix")
		return
	}
	s.desk(w, r)
}

func (s *Server) desk(w http.ResponseWriter, r *http.Request) {
	m, v, state := s.bus.Snapshot()
	result := map[string]any{"mix": m, "viewers": v, "record": state, "call": s.call.ID()}
	if s.isHost(r) {
		call := s.call.Snapshot()
		result["participants"] = call.Guests
		result["callRevision"] = call.Revision
		result["sharing"] = map[string]any{"call": call, "viewers": s.viewers.Snapshot(), "permanentKey": s.cfg.WatchKey != ""}
		result["renderer"], result["engines"] = s.bus.Renderers()
		layouts := map[string][]scenes.Panel{}
		count := len(m.Sources)
		if count < 2 {
			count = 4
		}
		for _, scene := range scenes.Catalog {
			layouts[scene.ID] = scene.Resolve(count).Panels
		}
		result["layouts"] = layouts
	} else {
		// Screen presence and rendering choices belong to the private desk.
		m.Sources = []video.Source{}
		m.ScreenLevels = nil
		m.Engine, m.Actual = "", ""
		result["mix"] = m
	}
	httpapi.JSON(w, 200, result)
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
	id := r.PathValue("id")
	if id == "" {
		id = filepath.Base(s.bus.File())
	}
	file, err := s.bus.OpenRecording(id)
	if err != nil {
		httpapi.Error(w, 404, "no_file")
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		httpapi.Error(w, 404, "no_file")
		return
	}
	if r.URL.Query().Has("download") || r.PathValue("id") == "" {
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": id}))
	}
	w.Header().Set("Content-Type", "video/mp2t")
	http.ServeContent(w, r, id, info.ModTime(), file)
}
func (s *Server) archive(w http.ResponseWriter, r *http.Request) {
	list, err := s.bus.Recordings()
	if err != nil {
		httpapi.Error(w, 500, "archive_error")
		return
	}
	httpapi.JSON(w, 200, list)
}
func (s *Server) playlist(w http.ResponseWriter, r *http.Request) {
	list, err := s.bus.Playlist(r.PathValue("id"))
	if err != nil {
		httpapi.Error(w, 404, "no_file")
		return
	}
	w.Header().Set("Content-Type", "application/vnd.apple.mpegurl")
	w.Write([]byte(list))
}
func (s *Server) editRecording(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Title  string
		Delete bool
	}
	if !httpapi.Decode(w, r, &input) {
		return
	}
	if input.Delete && s.cfg.Access != nil && !s.cfg.Access.Identity(r).Owner {
		httpapi.Error(w, 403, "owner_required")
		return
	}
	if s.bus.ChangeRecording(r.PathValue("id"), input.Title, input.Delete) != nil {
		httpapi.Error(w, 400, "archive_error")
		return
	}
	w.WriteHeader(204)
}

func (s *Server) serveProgram(w http.ResponseWriter, r *http.Request, private bool) {
	run := r.PathValue("run")
	st, _, _ := s.runs.Snapshot(s.cfg.Room)
	allowed := st.RunID == run && (st.Phase == broadcast.Live || private && st.Phase == broadcast.Ready)
	if !allowed {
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

func (s *Server) program(w http.ResponseWriter, r *http.Request) {
	s.serveProgram(w, r, false)
}

func (s *Server) preview(w http.ResponseWriter, r *http.Request) {
	s.serveProgram(w, r, true)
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
