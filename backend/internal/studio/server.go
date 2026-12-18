package studio

import (
	"crypto/rand"
	"io/fs"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/shanth1/podcaster/station/internal/access"
	"github.com/shanth1/podcaster/station/internal/auth"
	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/broadcast/memory"
	"github.com/shanth1/podcaster/station/internal/broadcast/transport"
	"github.com/shanth1/podcaster/station/internal/chat"
	"github.com/shanth1/podcaster/station/internal/httpapi"
	"github.com/shanth1/podcaster/station/internal/notify"
	"github.com/shanth1/podcaster/station/internal/program"
	"github.com/shanth1/podcaster/station/internal/room"
	"github.com/shanth1/podcaster/station/internal/scenes"
	"github.com/shanth1/podcaster/station/internal/video"
)

type Media interface {
	CloseCall(string) error
	DisconnectParticipant(call, identity string) error
	SessionToken(call, identity, role, session string) (string, error)
}
type Config struct {
	Access                         *access.Store
	Notifications                  *notify.Hub
	Origin, Channel                string
	BotLink                        func() string
	Feedback                       bool
	Web                            fs.FS
	SignalURL, StudioKey, WatchKey string
	Secure                         bool
	PairDir                        string
	Room                           string
	Chat                           bool
}
type Server struct {
	http.Handler
	cfg                             Config
	sessionKey                      string
	changes                         sync.Mutex
	loginLimit                      limiter
	loginMu                         sync.Mutex
	media                           Media
	bus                             *program.Bus
	runs                            *broadcast.Service
	mu                              sync.Mutex
	call                            *room.Call
	viewers                         *room.Viewers
	sourceLease                     map[string]hostSource
	publisherMu                     sync.Mutex
	publisherCall, publisherSession string
}

func New(cfg Config, media Media, workerURL, key, dir string) *Server {
	s := &Server{cfg: cfg, sessionKey: rand.Text(), media: media, call: room.NewCall(), viewers: room.NewViewers(cfg.WatchKey == ""), sourceLease: make(map[string]hostSource)}
	s.bus = program.New(workerURL, key, dir, func() (string, error) { return media.SessionToken(s.call.ID(), "renderer", "renderer", "") })
	rooms := []string{cfg.Room}
	s.runs = broadcast.New(&events{Store: memory.New(rooms), server: s}, s.bus)
	mux := http.NewServeMux()
	if cfg.Access != nil {
		cfg.Access.Mount(mux, s.throttle)
	}
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
	mux.HandleFunc("GET /api/config", s.config)
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("POST /api/guest", s.guest)
	private := http.NewServeMux()
	private.HandleFunc("POST /api/guest/source", s.guestSource)
	private.HandleFunc("POST /api/guest/join", s.joinGuest)
	private.HandleFunc("POST /api/studio/join", s.host(s.joinHost))
	private.HandleFunc("POST /api/studio/source", s.host(s.source))
	private.HandleFunc("POST /api/studio/start", s.host(s.start))
	private.HandleFunc("POST /api/studio/prepare", s.host(s.prepare))
	private.HandleFunc("POST /api/studio/{run}/stop", s.host(s.stop))
	private.HandleFunc("POST /api/studio/invite", s.host(s.issue))
	private.HandleFunc("POST /api/studio/revoke", s.host(s.revoke))
	private.HandleFunc("POST /api/studio/kick", s.host(s.kick))
	private.HandleFunc("POST /api/studio/viewers", s.host(s.setViewerMode))
	private.HandleFunc("POST /api/studio/viewers/invite", s.host(s.inviteViewer))
	private.HandleFunc("POST /api/studio/viewers/revoke", s.host(s.revokeViewer))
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
		chat.MountRunAPI(private, rooms, s.author, func(room, run string) (string, uint64, bool) {
			st, _, ok := s.runs.Snapshot(room)
			return string(st.Phase), st.Version, ok && room == cfg.Room && st.RunID == run
		})
	}
	var limit limiter
	mux.Handle("/api/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if id := r.Header.Get("X-Studio-Membership"); id != "" {
			if call := r.Header.Get("X-Studio-Call"); call != "" && call != s.call.ID() {
				httpapi.Error(w, 403, "call_closed")
				return
			}
			if guest, ok := s.currentGuest(r); !ok || guest.ID != id {
				httpapi.Error(w, 403, "kicked")
				return
			}
		}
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
		mux.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
			// Loopback development opts into host privileges by opening Studio.
			if path == "/studio" && cfg.Access == nil && cfg.StudioKey == "" && !cfg.Secure {
				s.cookie(w, "station_host", auth.Session(s.sessionKey, "host", time.Now().Add(7*24*time.Hour)))
			}
			http.ServeFileFS(w, r, cfg.Web, "index.html")
		})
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
		if session := r.Header.Get("X-Studio-Session"); session != "" && cfg.Access != nil && cfg.Access.Identity(r).Session != session {
			httpapi.Error(w, 403, "host_required")
			return
		}
		protected.ServeHTTP(w, r)
	})
	return s
}

// AcceptSignal checks the signed ticket against current server state even
// when the RTC endpoint is on a different origin and has no Studio cookies.
func (s *Server) AcceptSignal(call, identity, session string) bool {
	if identity == "host" && s.cfg.Access != nil {
		s.publisherMu.Lock()
		defer s.publisherMu.Unlock()
		return s.call.ID() == call && s.publisherCall == call && session == s.publisherSession && s.cfg.Access.ValidSession(session)
	}
	if identity == "renderer" || identity == "host" {
		return s.call.ID() == call
	}
	id, ok := strings.CutPrefix(identity, "guest-")
	return ok && s.call.Valid(id, call)
}

func (s *Server) Bus() *program.Bus { return s.bus }

func (s *Server) Close() { s.runs.Close(); s.bus.WaitRecording() }

func cookieValue(r *http.Request, name string) string {
	cookie, err := r.Cookie(name)
	if err != nil {
		return ""
	}
	return cookie.Value
}

func (s *Server) cookie(w http.ResponseWriter, name, value string) {
	age := 0
	if name == "station_host" || name == "station_view" {
		age = 7 * 24 * 3600
	}
	http.SetCookie(w, &http.Cookie{Name: name, Value: value, MaxAge: age, Path: "/", Secure: s.cfg.Secure, HttpOnly: true, SameSite: http.SameSiteStrictMode})
}

func (s *Server) isHost(r *http.Request) bool {
	if s.cfg.Access != nil {
		return s.cfg.Access.Identity(r).ID != ""
	}
	cookie := cookieValue(r, "station_host")
	key := s.cfg.StudioKey
	if key == "" && !s.cfg.Secure {
		key = s.sessionKey
	}
	return auth.Valid(key, "host", cookie)
}

func (s *Server) sessionID(r *http.Request, scope string) string {
	return auth.BoundID(s.sessionKey, scope, cookieValue(r, "station_"+scope))
}

func (s *Server) bind(w http.ResponseWriter, scope, id string) {
	s.cookie(w, "station_"+scope, auth.Bind(s.sessionKey, scope, id))
}

func (s *Server) permanentViewer(r *http.Request) bool {
	cookie := cookieValue(r, "station_view")
	return auth.Valid(s.cfg.WatchKey, "viewer", cookie)
}

func (s *Server) currentGuest(r *http.Request) (room.Guest, bool) {
	return s.call.Guest(s.sessionID(r, "guest"))
}

func (s *Server) access(r *http.Request) bool {
	if s.isHost(r) || s.permanentViewer(r) {
		return true
	}
	if _, ok := s.currentGuest(r); ok {
		return true
	}
	return s.viewers.Access(s.sessionID(r, "pass"))
}

func (s *Server) author(r *http.Request) (chat.Author, bool) {
	// A tab bound to a membership cannot fall back to another browser role.
	if expected := r.Header.Get("X-Studio-Membership"); expected != "" {
		guest, ok := s.currentGuest(r)
		if !ok || guest.ID != expected {
			return chat.Author{}, false
		}
		return chat.Author{ID: guest.ID, Role: "guest", Name: guest.Name}, true
	}
	if s.isHost(r) {
		if s.cfg.Access != nil {
			id := s.cfg.Access.Identity(r)
			return chat.Author{ID: "host-" + id.ID, Role: "host", Name: id.Name}, id.ID != ""
		}
		return chat.Author{ID: "host", Role: "host", Name: ""}, true
	}
	if guest, ok := s.currentGuest(r); ok {
		return chat.Author{ID: guest.ID, Role: "guest", Name: guest.Name}, true
	}
	if id := s.sessionID(r, "alias"); len(id) >= 5 && s.access(r) {
		return chat.Author{ID: id, Role: "viewer", Name: strings.ToUpper(id[:5])}, true
	}
	return chat.Author{}, false
}

func (s *Server) config(w http.ResponseWriter, r *http.Request) {
	guest, guestAuthorized := s.currentGuest(r)
	if !s.isHost(r) && !guestAuthorized && s.access(r) && s.sessionID(r, "alias") == "" {
		s.bind(w, "alias", rand.Text())
	}
	result := map[string]any{"profile": "station", "authorized": s.isHost(r), "access": s.access(r), "room": s.cfg.Room, "scenes": scenes.Catalog}
	if s.cfg.Access != nil {
		id := s.cfg.Access.Identity(r)
		result["passkeys"] = true
		result["owner"] = id.Owner
		result["hostSession"] = id.Session
	}
	if s.cfg.BotLink != nil {
		if link := s.cfg.BotLink(); link != "" {
			result["bot"] = link
			result["feedback"] = s.cfg.Feedback
		}
	}
	if s.cfg.Channel != "" {
		result["channel"] = s.cfg.Channel
	}
	if guestAuthorized {
		result["guest"] = guest
		result["call"] = guest.CallID
	}
	httpapi.JSON(w, 200, result)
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
		} else if session, err := s.viewers.Redeem(input.Key); err == nil {
			s.bind(w, "pass", session.ID)
		} else if room.IsCapacity(err) {
			roomError(w, err)
			return
		} else {
			httpapi.Error(w, 403, "invalid_key")
			return
		}
	} else if s.cfg.Access == nil && s.cfg.StudioKey != "" && (auth.Equal(s.cfg.StudioKey, input.Key) || auth.Pair(s.cfg.PairDir, input.Key)) {
		s.cookie(w, "station_host", auth.Session(s.cfg.StudioKey, "host", until))
	} else {
		httpapi.Error(w, 403, "invalid_key")
		return
	}
	w.WriteHeader(204)
}

type targetInput struct {
	ID       string `json:"id"`
	Revision uint64 `json:"revision"`
}

type revisionInput struct {
	Revision uint64 `json:"revision"`
}

func (s *Server) sharing(w http.ResponseWriter, r *http.Request) {
	httpapi.JSON(w, 200, map[string]any{"call": s.call.Snapshot(), "viewers": s.viewers.Snapshot(), "permanentKey": s.cfg.WatchKey != ""})
}

func (s *Server) setViewerMode(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Mode     string `json:"mode"`
		Revision uint64 `json:"revision"`
	}
	if !httpapi.Decode(w, r, &input) {
		return
	}
	if _, err := s.viewers.SetMode(input.Mode, input.Revision); err != nil {
		roomError(w, err)
		return
	}
	s.sharing(w, r)
}

func (s *Server) inviteViewer(w http.ResponseWriter, r *http.Request) {
	var input revisionInput
	if !httpapi.Decode(w, r, &input) {
		return
	}
	if _, err := s.viewers.Issue(input.Revision); err != nil {
		roomError(w, err)
		return
	}
	s.sharing(w, r)
}

func (s *Server) revokeViewer(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Revision uint64 `json:"revision"`
		Sessions bool   `json:"sessions"`
	}
	if !httpapi.Decode(w, r, &input) {
		return
	}
	if err := s.viewers.Revoke(input.Revision, input.Sessions); err != nil {
		roomError(w, err)
		return
	}
	s.sharing(w, r)
}

func roomError(w http.ResponseWriter, err error) {
	switch {
	case room.IsRevision(err):
		httpapi.Error(w, 409, "revision_conflict")
	case room.IsCapacity(err):
		httpapi.Error(w, 409, "capacity")
	case err.Error() == "invalid_mode", err.Error() == "public_access", err.Error() == "invalid_key":
		httpapi.Error(w, 409, err.Error())
	default:
		httpapi.Error(w, 503, "unavailable")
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

func (s *Server) ticket(w http.ResponseWriter, call, identity, role, session string, valid func() bool) {
	token, err := s.media.SessionToken(call, identity, role, session)
	if err != nil {
		httpapi.Error(w, 503, "media_unavailable")
		return
	}
	if !valid() {
		httpapi.Error(w, 409, "access_required")
		return
	}
	httpapi.JSON(w, 200, map[string]any{"url": s.cfg.SignalURL, "call": call, "identity": identity, "token": token, "expiresAt": time.Now().Add(110 * time.Second)})
}

func (s *Server) issue(w http.ResponseWriter, r *http.Request) {
	var input revisionInput
	if !httpapi.Decode(w, r, &input) {
		return
	}
	if _, err := s.call.Issue(input.Revision); err != nil {
		roomError(w, err)
		return
	}
	s.sharing(w, r)
}

func (s *Server) revoke(w http.ResponseWriter, r *http.Request) {
	var input targetInput
	if !httpapi.Decode(w, r, &input) {
		return
	}
	if !s.call.RevokeInvitation(input.ID, input.Revision) {
		httpapi.Error(w, 409, "revision_conflict")
		return
	}
	s.sharing(w, r)
}

func (s *Server) kick(w http.ResponseWriter, r *http.Request) {
	var input targetInput
	if !httpapi.Decode(w, r, &input) {
		return
	}
	s.changes.Lock()
	guest, ok := s.call.Kick(input.ID, input.Revision)
	if ok && guest.ID != "" {
		s.bus.RemoveParticipant(guest.Identity)
	}
	s.changes.Unlock()
	if !ok {
		httpapi.Error(w, 409, "revision_conflict")
		return
	}
	if guest.ID == "" {
		s.sharing(w, r)
		return
	}
	s.mu.Lock()
	delete(s.sourceLease, guest.ID)
	s.mu.Unlock()
	if err := s.media.DisconnectParticipant(guest.CallID, guest.Identity); err != nil {
		httpapi.Error(w, 503, "media_cleanup_failed")
		return
	}
	s.sharing(w, r)
}

// guest redeems or resumes a membership without creating a media connection.
func (s *Server) guest(w http.ResponseWriter, r *http.Request) {
	var input struct{ Code string }
	if !httpapi.Decode(w, r, &input) || (input.Code != "" && s.throttle(w, r)) {
		return
	}
	s.changes.Lock()
	defer s.changes.Unlock()
	resume := s.sessionID(r, "guest")
	guest, ok := s.call.Redeem(input.Code, resume)
	if !ok {
		httpapi.Error(w, 403, "invalid_invite")
		return
	}
	if resume != guest.ID {
		s.bind(w, "guest", guest.ID)
		s.bus.EnsureParticipant(guest.Identity)
	}
	httpapi.JSON(w, 200, map[string]any{"call": s.call.ID(), "guest": guest})
}

func (s *Server) closeCall(w http.ResponseWriter, r *http.Request) {
	var input targetInput
	if !httpapi.Decode(w, r, &input) {
		return
	}
	s.changes.Lock()
	st, _, _ := s.runs.Snapshot(s.cfg.Room)
	if st.Phase == broadcast.Preparing || st.Phase == broadcast.Ready || st.Phase == broadcast.Starting || st.Phase == broadcast.Live || st.Phase == broadcast.Stopping {
		s.changes.Unlock()
		httpapi.Error(w, 409, "occupied")
		return
	}
	previous, err := s.call.Close(input.ID, input.Revision)
	if err != nil {
		s.changes.Unlock()
		roomError(w, err)
		return
	}
	for _, guest := range previous.Guests {
		s.bus.RemoveParticipant(guest.Identity)
	}
	s.mu.Lock()
	s.bus.SyncSources(video.Publications{})
	s.sourceLease = make(map[string]hostSource)
	s.mu.Unlock()
	s.changes.Unlock()
	if err := s.media.CloseCall(previous.ID); err != nil {
		httpapi.Error(w, 503, "media_cleanup_failed")
		return
	}
	w.WriteHeader(204)
}
