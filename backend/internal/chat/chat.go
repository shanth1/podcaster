package chat

import (
	"embed"
	"net/http"
	"slices"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/shanth1/podcaster/station/internal/httpapi"
)

const historyLimit = 50

type Author struct {
	ID   string
	Role string
	Name string
}

type Message struct {
	ID       uint64 `json:"id"`
	Text     string `json:"text"`
	Role     string `json:"role"`
	AuthorID string `json:"authorId,omitempty"`
	Name     string `json:"name,omitempty"`
}

type channel struct {
	mu      sync.Mutex
	history []Message
	next    uint64
	changed chan struct{}
	closed  bool
}

func (c *channel) snapshot() (any, <-chan struct{}) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]Message{}, c.history...), c.changed
}

func (c *channel) postAuthor(text string, author Author) Message {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed {
		return Message{}
	}
	c.next++
	msg := Message{ID: c.next, Text: text, Role: author.Role, AuthorID: author.ID, Name: author.Name}
	c.history = append(c.history, msg)
	if len(c.history) > historyLimit {
		c.history = c.history[1:]
	}
	close(c.changed)
	c.changed = make(chan struct{})
	return msg
}

func (c *channel) post(text, role string) Message {
	return c.postAuthor(text, Author{Role: role})
}

//go:embed panel.html
var assets embed.FS

func Mount(mux *http.ServeMux, rooms []string) {
	mux.HandleFunc("GET /modules/chat", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, assets, "panel.html")
	})
	MountAPI(mux, rooms, func(_ *http.Request, role string) bool {
		return role == "viewer" || role == "host"
	})
}

func MountAPI(mux *http.ServeMux, rooms []string, allowRole func(*http.Request, string) bool) {
	for _, id := range rooms {
		c := &channel{changed: make(chan struct{})}
		route := "/api/rooms/" + id + "/messages"
		mux.HandleFunc("GET "+route, func(w http.ResponseWriter, r *http.Request) {
			messages, _ := c.snapshot()
			httpapi.JSON(w, 200, messages)
		})
		mux.HandleFunc("GET "+route+"/events", func(w http.ResponseWriter, r *http.Request) {
			httpapi.Stream(w, r, c.snapshot)
		})
		mux.HandleFunc("POST "+route, func(w http.ResponseWriter, r *http.Request) {
			var input struct {
				Text string `json:"text"`
				Role string `json:"role"`
			}
			if !httpapi.Decode(w, r, &input) {
				return
			}
			text := strings.TrimSpace(input.Text)
			if text == "" || utf8.RuneCountInString(text) > 400 {
				httpapi.Error(w, 400, "invalid_message")
				return
			}
			if input.Role == "" {
				input.Role = "viewer"
			}
			if !allowRole(r, input.Role) {
				httpapi.Error(w, 400, "invalid_role")
				return
			}
			httpapi.JSON(w, 201, c.post(text, input.Role))
		})
	}
}

// RunResolver returns the authoritative phase and version of a run. The
// callback belongs to the composition root so chat does not depend on the
// broadcast package.
type RunResolver func(room, run string) (phase string, version uint64, ok bool)

type runChannel struct {
	id      string
	version uint64
	channel *channel
}

type runChannels struct {
	mu    sync.Mutex
	rooms map[string]runChannel
}

func activePhase(phase string) bool { return phase == "starting" || phase == "live" }

func (r *runChannels) get(room, run string, resolve RunResolver) (*channel, bool) {
	phase, version, ok := resolve(room, run)
	if !ok || !activePhase(phase) {
		return nil, false
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	current, exists := r.rooms[room]
	if exists && current.id == run {
		return current.channel, true
	}
	// The resolver has already authenticated the current run. The version check
	// also prevents a delayed resolver from moving a room back to an older run.
	if exists && version < current.version {
		return nil, false
	}
	if exists {
		current.channel.mu.Lock()
		current.channel.closed = true
		close(current.channel.changed)
		current.channel.mu.Unlock()
	}
	c := &channel{changed: make(chan struct{})}
	r.rooms[room] = runChannel{id: run, version: version, channel: c}
	return c, true
}

func MountRunAPI(mux *http.ServeMux, rooms []string, identify func(*http.Request) (Author, bool), resolve RunResolver) {
	registry := &runChannels{rooms: make(map[string]runChannel)}
	validRoom := func(id string) bool { return slices.Contains(rooms, id) }
	mux.HandleFunc("GET /api/rooms/{room}/broadcast/{run}/messages", func(w http.ResponseWriter, r *http.Request) {
		room, run := r.PathValue("room"), r.PathValue("run")
		if !validRoom(room) {
			httpapi.Error(w, 404, "stale_run")
			return
		}
		c, ok := registry.get(room, run, resolve)
		if !ok {
			httpapi.Error(w, 404, "stale_run")
			return
		}
		messages, _ := c.snapshot()
		httpapi.JSON(w, 200, messages)
	})
	mux.HandleFunc("GET /api/rooms/{room}/broadcast/{run}/messages/events", func(w http.ResponseWriter, r *http.Request) {
		room, run := r.PathValue("room"), r.PathValue("run")
		if !validRoom(room) {
			httpapi.Error(w, 404, "stale_run")
			return
		}
		c, ok := registry.get(room, run, resolve)
		if !ok {
			httpapi.Error(w, 404, "stale_run")
			return
		}
		r = httpapi.WithStreamCheck(r, func() bool {
			phase, _, ok := resolve(room, run)
			return ok && activePhase(phase)
		})
		httpapi.Stream(w, r, c.snapshot)
	})
	mux.HandleFunc("POST /api/rooms/{room}/broadcast/{run}/messages", func(w http.ResponseWriter, r *http.Request) {
		room, run := r.PathValue("room"), r.PathValue("run")
		var input struct {
			Text string `json:"text"`
		}
		if !validRoom(room) {
			httpapi.Error(w, 404, "stale_run")
			return
		}
		if !httpapi.Decode(w, r, &input) {
			return
		}
		text := strings.TrimSpace(input.Text)
		if text == "" || utf8.RuneCountInString(text) > 400 {
			httpapi.Error(w, 400, "invalid_message")
			return
		}
		author, ok := identify(r)
		if !ok {
			httpapi.Error(w, 403, "identity_required")
			return
		}
		c, ok := registry.get(room, run, resolve)
		if !ok {
			httpapi.Error(w, 409, "stale_run")
			return
		}
		message := c.postAuthor(text, author)
		if message.ID == 0 {
			httpapi.Error(w, 409, "stale_run")
			return
		}
		httpapi.JSON(w, 201, message)
	})
}
