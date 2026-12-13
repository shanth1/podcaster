package studio

import (
	"crypto/rand"
	"crypto/subtle"
	"io/fs"
	"log"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/broadcast/memory"
	"github.com/shanth1/podcaster/station/internal/broadcast/transport"
	"github.com/shanth1/podcaster/station/internal/chat"
	"github.com/shanth1/podcaster/station/internal/httpapi"
	"github.com/shanth1/podcaster/station/mvp/internal/program"
	"github.com/shanth1/podcaster/station/mvp/internal/scenes"
)

type Media interface {
	CloseCall(string) error
	Token(call, role string) (string, error)
}
type Config struct {
	Web                            fs.FS
	SignalURL, StudioKey, WatchKey string
	Secure                         bool
	Room                           string
	Chat                           bool
}
type invitation struct {
	code, guest string
	expires     time.Time
}

type Server struct {
	http.Handler
	cfg             Config
	session, viewer string
	media           Media
	bus             *program.Bus
	runs            *broadcast.Service
	mu              sync.Mutex
	call            atomic.Value
	invite          invitation
}

func New(cfg Config, media Media, workerURL, key, dir string) *Server {
	s := &Server{cfg: cfg, session: rand.Text(), viewer: rand.Text(), media: media}
	s.call.Store(rand.Text())
	s.bus = program.New(workerURL, key, dir, func() (string, error) { return media.Token(s.call.Load().(string), "renderer") })
	rooms := []string{cfg.Room}
	s.runs = broadcast.New(memory.New(rooms), s.bus)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
	mux.HandleFunc("GET /api/config", func(w http.ResponseWriter, r *http.Request) {
		httpapi.JSON(w, 200, map[string]any{"profile": "mvp", "authorized": s.isHost(r), "access": s.access(r), "room": cfg.Room, "scenes": scenes.Catalog})
	})
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("POST /api/guest", s.guest)
	private := http.NewServeMux()
	private.HandleFunc("POST /api/studio/join", s.host(func(w http.ResponseWriter, r *http.Request) { s.join(w, "host") }))
	private.HandleFunc("POST /api/studio/start", s.host(s.start))
	private.HandleFunc("POST /api/studio/{run}/stop", s.host(s.stop))
	private.HandleFunc("POST /api/studio/invite", s.host(s.issue))
	private.HandleFunc("POST /api/studio/close", s.host(s.closeCall))
	private.HandleFunc("POST /api/studio/mix", s.host(s.mix))
	private.HandleFunc("POST /api/studio/{run}/record", s.host(s.record))
	private.HandleFunc("GET /api/studio/file", s.host(s.download))
	private.HandleFunc("GET /api/desk", s.desk)
	private.HandleFunc("POST /api/presence", s.presence)
	private.HandleFunc("GET /api/program/{run}/{name}", s.program)
	transport.MountStatus(private, s.runs)
	if cfg.Chat {
		chat.MountAPI(private, rooms, s.canChat)
	}
	var limit limiter
	mux.Handle("/api/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !s.access(r) {
			httpapi.Error(w, 403, "access_required")
			return
		}
		if r.Method == "POST" && r.URL.Path == "/api/rooms/"+cfg.Room+"/messages" && !limit.allow(r, cfg.Secure, time.Now()) {
			httpapi.Error(w, 429, "slow_down")
			return
		}
		private.ServeHTTP(w, r)
	}))
	for _, path := range []string{"/{$}", "/studio", "/watch", "/guest"} {
		mux.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) { http.ServeFileFS(w, r, cfg.Web, "index.html") })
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

func (s *Server) Bus() *program.Bus { return s.bus }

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

func (s *Server) access(r *http.Request) bool {
	if s.cfg.WatchKey == "" || s.isHost(r) || matches(r, "station_view", s.viewer) {
		return true
	}
	return s.canChat(r, "guest")
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Key    string
		Viewer bool
	}
	if !httpapi.Decode(w, r, &input) {
		return
	}
	key, name, value := s.cfg.StudioKey, "station_host", s.session
	if input.Viewer {
		key, name, value = s.cfg.WatchKey, "station_view", s.viewer
	}
	if key == "" || subtle.ConstantTimeCompare([]byte(input.Key), []byte(key)) != 1 {
		httpapi.Error(w, 403, "invalid_key")
		return
	}
	s.cookie(w, name, value)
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
		return matches(r, "station_guest", s.invite.guest)
	}
	return false
}

func (s *Server) join(w http.ResponseWriter, role string) {
	call := s.call.Load().(string)
	token, err := s.media.Token(call, role)
	if err != nil {
		httpapi.Error(w, 503, "media_unavailable")
		return
	}
	httpapi.JSON(w, 200, map[string]string{"url": s.cfg.SignalURL, "call": call, "token": token})
}

func (s *Server) issue(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	s.invite.code = rand.Text()
	s.invite.expires = time.Now().Add(10 * time.Minute)
	code := s.invite.code
	s.mu.Unlock()
	httpapi.JSON(w, 201, map[string]string{"code": code})
}

func (s *Server) guest(w http.ResponseWriter, r *http.Request) {
	var input struct{ Code string }
	if !httpapi.Decode(w, r, &input) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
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
	s.join(w, "guest")
}

func (s *Server) closeCall(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	st, _, _ := s.runs.Snapshot(s.cfg.Room)
	if st.Phase == broadcast.Starting || st.Phase == broadcast.Live || st.Phase == broadcast.Stopping {
		s.mu.Unlock()
		httpapi.Error(w, 409, "occupied")
		return
	}
	old := s.call.Swap(rand.Text()).(string)
	s.invite = invitation{}
	s.mu.Unlock()
	if err := s.media.CloseCall(old); err != nil {
		log.Printf("close call: %v", err)
	}
	w.WriteHeader(204)
}
