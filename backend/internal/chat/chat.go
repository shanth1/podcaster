package chat

import (
	"embed"
	"net/http"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/shanth1/podcaster/station/internal/httpapi"
)

const historyLimit = 50

type Message struct {
	ID   uint64 `json:"id"`
	Text string `json:"text"`
	Role string `json:"role"`
}

type channel struct {
	mu      sync.Mutex
	history []Message
	next    uint64
	changed chan struct{}
}

func (c *channel) snapshot() (any, <-chan struct{}) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]Message{}, c.history...), c.changed
}

func (c *channel) post(text, role string) Message {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.next++
	msg := Message{ID: c.next, Text: text, Role: role}
	c.history = append(c.history, msg)
	if len(c.history) > historyLimit {
		c.history = c.history[1:]
	}
	close(c.changed)
	c.changed = make(chan struct{})
	return msg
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
