package studio

import (
	"crypto/rand"
	"crypto/subtle"
	"io/fs"
	"net/http"
	"sync"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/broadcast/memory"
	"github.com/shanth1/podcaster/station/internal/broadcast/transport"
	"github.com/shanth1/podcaster/station/internal/chat"
	"github.com/shanth1/podcaster/station/internal/httpapi"
)

const room = "studio"

type Media interface {
	broadcast.Engine
	Token(run, role string) (string, error)
}

type Config struct {
	Web                  fs.FS
	SignalURL, StudioKey string
	Secure               bool
}

type invitation struct {
	run, code, guest string
	expires          time.Time
}

type Server struct {
	http.Handler
	cfg     Config
	session string
	media   Media
	runs    *broadcast.Service
	mu      sync.Mutex
	invite  invitation
}

func New(cfg Config, media Media) *Server {
	s := &Server{cfg: cfg, session: rand.Text(), media: media, runs: broadcast.New(memory.New([]string{room}), media)}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
	mux.HandleFunc("GET /api/config", func(w http.ResponseWriter, r *http.Request) {
		httpapi.JSON(w, 200, map[string]any{"profile": "mvp", "authorized": s.isHost(r)})
	})
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("POST /api/studio/start", s.host(s.start))
	mux.HandleFunc("POST /api/studio/{run}/resume", s.host(s.resume))
	mux.HandleFunc("POST /api/studio/{run}/stop", s.host(s.stop))
	mux.HandleFunc("POST /api/studio/{run}/invite", s.host(s.issue))
	mux.HandleFunc("POST /api/guest", s.guest)
	mux.HandleFunc("POST /api/viewer", s.viewer)
	transport.MountStatus(mux, s.runs)
	chat.MountAPI(mux, []string{room}, s.canChat)
	for _, path := range []string{"/{$}", "/studio", "/watch", "/guest"} {
		mux.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
			http.ServeFileFS(w, r, cfg.Web, "index.html")
		})
	}
	mux.Handle("GET /assets/", http.FileServerFS(cfg.Web))
	protected := http.NewCrossOriginProtection().Handler(mux)
	s.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		protected.ServeHTTP(w, r)
	})
	return s
}

func (s *Server) Close() { s.runs.Close() }

func matches(r *http.Request, name, value string) bool {
	c, err := r.Cookie(name)
	return err == nil && value != "" && subtle.ConstantTimeCompare([]byte(c.Value), []byte(value)) == 1
}

func (s *Server) cookie(w http.ResponseWriter, name, value string) {
	http.SetCookie(w, &http.Cookie{Name: name, Value: value, Path: "/", Secure: s.cfg.Secure, HttpOnly: true, SameSite: http.SameSiteStrictMode})
}

func (s *Server) isHost(r *http.Request) bool {
	return s.cfg.StudioKey == "" || matches(r, "station_host", s.session)
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Key string `json:"key"`
	}
	if !httpapi.Decode(w, r, &request) {
		return
	}
	if subtle.ConstantTimeCompare([]byte(request.Key), []byte(s.cfg.StudioKey)) != 1 {
		httpapi.Error(w, 403, "invalid_key")
		return
	}
	s.cookie(w, "station_host", s.session)
	w.WriteHeader(204)
}

func (s *Server) host(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.isHost(r) {
			httpapi.Error(w, 403, "host_required")
			return
		}
		next(w, r)
	}
}

func (s *Server) canChat(r *http.Request, role string) bool {
	switch role {
	case "viewer":
		return true
	case "host":
		return s.isHost(r)
	case "guest":
		s.mu.Lock()
		defer s.mu.Unlock()
		st, _, _ := s.runs.Snapshot(room)
		return st.Phase == broadcast.Live && st.RunID == s.invite.run && matches(r, "station_guest", s.invite.guest)
	}
	return false
}

func (s *Server) join(w http.ResponseWriter, run, role string) {
	token, err := s.media.Token(run, role)
	if err != nil {
		httpapi.Error(w, 503, "media_unavailable")
		return
	}
	httpapi.JSON(w, 200, map[string]string{"url": s.cfg.SignalURL, "runId": run, "token": token})
}

func (s *Server) start(w http.ResponseWriter, r *http.Request) {
	key := r.Header.Get("Idempotency-Key")
	if len(key) == 0 || len(key) > 128 {
		httpapi.Error(w, 400, "invalid_key")
		return
	}
	st, err := s.runs.Start(room, "duo", key)
	if err != nil || st.Phase != broadcast.Starting && st.Phase != broadcast.Live {
		httpapi.Error(w, 409, "occupied")
		return
	}
	s.join(w, st.RunID, "host")
}

func (s *Server) resume(w http.ResponseWriter, r *http.Request) {
	st, _, _ := s.runs.Snapshot(room)
	if st.RunID != r.PathValue("run") || (st.Phase != broadcast.Live && st.Phase != broadcast.Starting) {
		httpapi.Error(w, 409, "stale_run")
		return
	}
	s.join(w, st.RunID, "host")
}

func (s *Server) stop(w http.ResponseWriter, r *http.Request) {
	st, err := s.runs.Stop(room, r.PathValue("run"))
	if err != nil {
		httpapi.Error(w, 409, "stale_run")
		return
	}
	httpapi.JSON(w, 202, st)
}

func (s *Server) issue(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	st, _, _ := s.runs.Snapshot(room)
	if st.RunID != r.PathValue("run") || st.Phase != broadcast.Live {
		httpapi.Error(w, 409, "offline")
		return
	}
	s.invite = invitation{run: st.RunID, code: rand.Text(), expires: time.Now().Add(10 * time.Minute)}
	httpapi.JSON(w, 201, map[string]string{"code": s.invite.code})
}

func (s *Server) guest(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Code string `json:"code"`
	}
	if !httpapi.Decode(w, r, &input) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	st, _, _ := s.runs.Snapshot(room)
	if st.Phase != broadcast.Live || st.RunID != s.invite.run {
		httpapi.Error(w, 409, "offline")
		return
	}
	if input.Code != "" {
		if time.Now().After(s.invite.expires) || subtle.ConstantTimeCompare([]byte(input.Code), []byte(s.invite.code)) != 1 {
			httpapi.Error(w, 403, "invalid_invite")
			return
		}
		s.invite.code = ""
		s.invite.guest = rand.Text()
		s.cookie(w, "station_guest", s.invite.guest)
	} else if !matches(r, "station_guest", s.invite.guest) {
		httpapi.Error(w, 403, "invalid_invite")
		return
	}
	s.join(w, st.RunID, "guest")
}

func (s *Server) viewer(w http.ResponseWriter, r *http.Request) {
	st, _, _ := s.runs.Snapshot(room)
	if st.Phase != broadcast.Live {
		httpapi.Error(w, 409, "offline")
		return
	}
	s.join(w, st.RunID, "viewer")
}
