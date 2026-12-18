package chat

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRunIsolation(t *testing.T) {
	mux := http.NewServeMux()
	phase, run, version := "starting", "a", uint64(1)
	resolve := func(room, requested string) (string, uint64, bool) {
		return phase, version, room == "studio" && requested == run
	}
	MountRunAPI(mux, []string{"studio"}, func(_ *http.Request) (Author, bool) {
		return Author{ID: "viewer-a", Role: "viewer", Name: "A1B2"}, true
	}, resolve)
	send := func(method, path, body string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		return w
	}
	path := func(id string) string { return "/api/rooms/studio/broadcast/" + id + "/messages" }
	if w := send("POST", path("a"), `{"text":"first"}`); w.Code != 201 {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := send("GET", path("a"), ""); w.Code != 200 || !strings.Contains(w.Body.String(), "first") {
		t.Fatal(w.Code, w.Body.String())
	}
	run, version = "b", 2
	if w := send("GET", path("a"), ""); w.Code != 404 {
		t.Fatal("stale history remained readable", w.Code)
	}
	if w := send("POST", path("a"), `{"text":"wrong run"}`); w.Code != 409 {
		t.Fatal("stale write accepted", w.Code)
	}
	if w := send("GET", path("b"), ""); w.Code != 200 || strings.Contains(w.Body.String(), "first") || strings.Contains(w.Body.String(), "wrong run") {
		t.Fatal("history crossed runs", w.Code, w.Body.String())
	}
	if w := send("POST", path("b"), `{"text":"second"}`); w.Code != 201 {
		t.Fatal(w.Code, w.Body.String())
	}
	phase, version = "live", 3
	if w := send("GET", path("b"), ""); !strings.Contains(w.Body.String(), "second") {
		t.Fatal("phase update cleared the same run", w.Body.String())
	}
	phase = "ended"
	if w := send("GET", path("b"), ""); w.Code != 404 {
		t.Fatal("ended chat remained readable", w.Code)
	}
}

func TestRunRoleValidation(t *testing.T) {
	mux := http.NewServeMux()
	MountRunAPI(mux, []string{"studio"}, func(_ *http.Request) (Author, bool) {
		return Author{ID: "viewer-a", Role: "viewer", Name: "A1B2"}, true
	}, func(_, _ string) (string, uint64, bool) {
		return "live", 1, true
	})
	r := httptest.NewRequest("POST", "/api/rooms/studio/broadcast/a/messages", strings.NewReader(`{"text":"spoof","role":"host"}`))
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	if w.Code != 400 {
		t.Fatal(w.Code)
	}
}

func TestBoundedHistory(t *testing.T) {
	c := &channel{changed: make(chan struct{})}
	_, changed := c.snapshot()
	for range historyLimit + 2 {
		c.post("hello", "viewer")
	}
	select {
	case <-changed:
	default:
		t.Fatal("no notification")
	}
	list, _ := c.snapshot()
	items := list.([]Message)
	if len(items) != historyLimit || items[0].ID != 3 {
		t.Fatal(items)
	}
}

func TestDelayedPostCannotWriteRetiredRun(t *testing.T) {
	registry := runChannels{rooms: make(map[string]runChannel)}
	version := uint64(1)
	resolve := func(string, string) (string, uint64, bool) { return "live", version, true }
	old, _ := registry.get("studio", "first", resolve)
	version++
	next, _ := registry.get("studio", "second", resolve)
	if msg := old.postAuthor("late", Author{Role: "viewer"}); msg.ID != 0 {
		t.Fatal("late write accepted on retired channel")
	}
	if msg := next.postAuthor("new", Author{Role: "viewer"}); msg.ID != 1 {
		t.Fatal("new channel was affected")
	}
}
