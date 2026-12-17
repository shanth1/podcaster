package studio

import (
	"crypto/rand"
	"io/fs"
	"log"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/shanth1/podcaster/station/internal/auth"
	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/broadcast/memory"
	"github.com/shanth1/podcaster/station/internal/broadcast/transport"
	"github.com/shanth1/podcaster/station/internal/chat"
	"github.com/shanth1/podcaster/station/internal/httpapi"
	"github.com/shanth1/podcaster/station/internal/program"
	"github.com/shanth1/podcaster/station/internal/scenes"
)

type Media interface {
	CloseCall(string) error
	Token(call, role string) (string, error)
}
type Config struct {
	Web                            fs.FS
	SignalURL, StudioKey, WatchKey string
	Secure                         bool
	PairDir                        string
	Room                           string
	Chat                           bool
}
type Server struct {
	http.Handler
	cfg           Config
	guestID       string
	viewerInvite  auth.Invitation
	viewerSession string
	public        bool
	loginLimit    limiter
	loginMu       sync.Mutex
	media         Media
	bus           *program.Bus
	runs          *broadcast.Service
	mu            sync.Mutex
	call          atomic.Value
	invite        auth.Invitation
	sourceLease   hostSource
}

func New(cfg Config, media Media, workerURL, key, dir string) *Server {
	s := &Server{cfg: cfg, public: cfg.WatchKey == "", media: media}
	s.call.Store(rand.Text())
	s.bus = program.New(workerURL, key, dir, func() (string, error) { return media.Token(s.call.Load().(string), "renderer") })
	rooms := []string{cfg.Room}
	s.runs = broadcast.New(memory.New(rooms), s.bus)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
	mux.HandleFunc("GET /api/config", func(w http.ResponseWriter, r *http.Request) {
		httpapi.JSON(w, 200, map[string]any{"profile": "station", "authorized": s.isHost(r), "access": s.access(r), "room": cfg.Room, "scenes": scenes.Catalog})
	})
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("POST /api/guest", s.guest)
	private := http.NewServeMux()
	private.HandleFunc("POST /api/studio/join", s.host(s.joinHost))
	private.HandleFunc("POST /api/studio/source", s.host(s.source))
	private.HandleFunc("POST /api/studio/start", s.host(s.start))
	private.HandleFunc("POST /api/studio/prepare", s.host(s.prepare))
	private.HandleFunc("POST /api/studio/{run}/stop", s.host(s.stop))
	private.HandleFunc("POST /api/studio/invite", s.host(s.issue))
	private.HandleFunc("POST /api/studio/revoke", s.host(s.revoke))
	private.HandleFunc("POST /api/studio/viewers", s.host(s.viewers))
	private.HandleFunc("GET /api/studio/sharing", s.host(s.sharing))
	private.HandleFunc("POST /api/studio/close", s.host(s.closeCall))
	private.HandleFunc("POST /api/studio/mix", s.host(s.mix))
	private.HandleFunc("POST /api/studio/{run}/record", s.host(s.record))
	private.HandleFunc("GET /api/studio/file", s.host(s.download))
	private.HandleFunc("GET /api/studio/recordings", s.host(s.archive))
	private.HandleFunc("POST /api/studio/recordings/{id}/edit", s.host(s.editRecording))
	private.HandleFunc("GET /api/studio/recordings/{id}/file.ts", s.host(s.download))
	private.HandleFunc("GET /api/studio/recordings/{id}/index.m3u8", s.host(s.playlist))
	private.HandleFunc("GET /api/desk", s.desk)
	private.HandleFunc("POST /api/presence", s.presence)
	private.HandleFunc("GET /api/program/{run}/{name}", s.program)
	private.HandleFunc("GET /api/studio/preview/{run}/{name}", s.host(s.preview))
	transport.MountStatus(private, s.runs)
	if cfg.Chat {
		chat.MountRunAPI(private, rooms, s.canChat, func(room, run string) (string, uint64, bool) {
			st, _, ok := s.runs.Snapshot(room)
			return string(st.Phase), st.Version, ok && room == cfg.Room && st.RunID == run
		})
	}
	var limit limiter
	mux.Handle("/api/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !s.access(r) {
			httpapi.Error(w, 403, "access_required")
			return
		}
		if r.Method == "POST" && strings.HasPrefix(r.URL.Path, "/api/rooms/"+cfg.Room+"/broadcast/") && strings.HasSuffix(r.URL.Path, "/messages") && !limit.allow(r, cfg.Secure && r.TLS == nil, time.Now()) {
			httpapi.Error(w, 429, "slow_down")
			return
		}
		if strings.HasSuffix(r.URL.Path, "/events") {
			original := r
			r = httpapi.WithStreamCheck(r, func() bool { return s.access(original) })
		}
		private.ServeHTTP(w, r)
	}))
	for _, path := range []string{"/{$}", "/studio", "/watch", "/guest"} {
		mux.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) { http.ServeFileFS(w, r, cfg.Web, "index.html") })
	}
	mux.HandleFunc("GET /radio", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, cfg.Web, "radio.html")
	})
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

func (s *Server) Close() { s.runs.Close(); s.bus.WaitRecording() }

func matches(r *http.Request, name, value string) bool {
	c, err := r.Cookie(name)
	return err == nil && auth.Equal(c.Value, value)
}

func (s *Server) cookie(w http.ResponseWriter, name, value string) {
	age := 0
	if name == "station_host" || name == "station_view" {
		age = 7 * 24 * 3600
	}
	http.SetCookie(w, &http.Cookie{Name: name, Value: value, MaxAge: age, Path: "/", Secure: s.cfg.Secure, HttpOnly: true, SameSite: http.SameSiteStrictMode})
}

func (s *Server) isHost(r *http.Request) bool {
	c, err := r.Cookie("station_host")
	return s.cfg.StudioKey == "" || err == nil && auth.Valid(s.cfg.StudioKey, "host", c.Value)
}

func (s *Server) access(r *http.Request) bool {
	if s.isHost(r) {
		return true
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := r.Cookie("station_view")
	return s.public || (err == nil && auth.Valid(s.cfg.WatchKey, "viewer", c.Value)) || matches(r, "station_pass", s.viewerSession) || matches(r, "station_guest", s.guestID)
}

func (s *Server) throttle(w http.ResponseWriter, r *http.Request) bool {
	if s.loginLimit.allow(r, s.cfg.Secure && r.TLS == nil, time.Now()) {
		return false
	}
	httpapi.Error(w, 429, "slow_down")
	return true
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Key    string
		Viewer bool
	}
	if !httpapi.Decode(w, r, &input) || s.throttle(w, r) {
		return
	}
	s.loginMu.Lock()
	defer s.loginMu.Unlock()
	until := time.Now().Add(7 * 24 * time.Hour)
	if input.Viewer {
		if auth.Equal(s.cfg.WatchKey, input.Key) {
			s.cookie(w, "station_view", auth.Session(s.cfg.WatchKey, "viewer", until))
		} else {
			s.mu.Lock()
			defer s.mu.Unlock()
			if !s.viewerInvite.Accept(input.Key) {
				httpapi.Error(w, 403, "invalid_key")
				return
			}
			s.cookie(w, "station_pass", s.viewerSession)
		}
	} else if s.cfg.StudioKey != "" && (auth.Equal(s.cfg.StudioKey, input.Key) || auth.Pair(s.cfg.PairDir, input.Key)) {
		s.cookie(w, "station_host", auth.Session(s.cfg.StudioKey, "host", until))
	} else {
		httpapi.Error(w, 403, "invalid_key")
		return
	}
	w.WriteHeader(204)
}

func (s *Server) sharing(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	httpapi.JSON(w, 200, map[string]any{"public": s.public, "canRestrict": s.cfg.WatchKey != "", "hasPass": s.viewerSession != "", "guestPending": s.invite.Code != "" && time.Now().Before(s.invite.Expires)})
}

func (s *Server) viewers(w http.ResponseWriter, r *http.Request) {
	var input struct{ Mode string }
	if !httpapi.Decode(w, r, &input) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cfg.WatchKey == "" {
		httpapi.Error(w, 409, "public_only")
		return
	}
	switch input.Mode {
	case "public", "private":
		s.public = input.Mode == "public"
		s.viewerInvite = auth.Invitation{}
		s.viewerSession = ""
		w.WriteHeader(204)
	case "invite":
		if s.public {
			httpapi.Error(w, 409, "public_access")
			return
		}
		offer, err := auth.Issue()
		if err != nil {
			httpapi.Error(w, 503, "unavailable")
			return
		}
		s.viewerInvite = offer
		s.viewerSession = rand.Text()
		httpapi.JSON(w, 201, offer)
	default:
		httpapi.Error(w, 400, "invalid_mode")
	}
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
		return matches(r, "station_guest", s.guestID)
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
	defer s.mu.Unlock()
	offer, err := auth.Issue()
	if err != nil {
		httpapi.Error(w, 503, "unavailable")
		return
	}
	s.invite = offer
	httpapi.JSON(w, 201, offer)
}

func (s *Server) revoke(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	s.invite = auth.Invitation{}
	s.mu.Unlock()
	w.WriteHeader(204)
}

func (s *Server) guest(w http.ResponseWriter, r *http.Request) {
	var input struct{ Code string }
	if !httpapi.Decode(w, r, &input) || s.throttle(w, r) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if input.Code != "" {
		if !s.invite.Accept(input.Code) {
			httpapi.Error(w, 403, "invalid_invite")
			return
		}
		s.invite = auth.Invitation{}
		s.guestID = rand.Text()
		s.cookie(w, "station_guest", s.guestID)
	} else if !matches(r, "station_guest", s.guestID) {
		httpapi.Error(w, 403, "invalid_invite")
		return
	}
	s.join(w, "guest")
}

func (s *Server) closeCall(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	st, _, _ := s.runs.Snapshot(s.cfg.Room)
	if st.Phase == broadcast.Preparing || st.Phase == broadcast.Ready || st.Phase == broadcast.Starting || st.Phase == broadcast.Live || st.Phase == broadcast.Stopping {
		s.mu.Unlock()
		httpapi.Error(w, 409, "occupied")
		return
	}
	old := s.call.Swap(rand.Text()).(string)
	s.invite = auth.Invitation{}
	s.guestID = ""
	s.sourceLease = hostSource{}
	s.mu.Unlock()
	if err := s.media.CloseCall(old); err != nil {
		log.Printf("close call: %v", err)
	}
	w.WriteHeader(204)
}
