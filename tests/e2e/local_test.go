package e2e_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/shanth1/podcaster/station/internal/station"
)

const base = "/api/rooms/a/broadcast"

type state struct {
	RunID string `json:"runId"`
	Phase string `json:"phase"`
}

func setup(t *testing.T) *station.App {
	t.Helper()
	app, err := station.New(station.Config{Rooms: []string{"a", "b"}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(app.Close)
	return app
}

func request(t *testing.T, app http.Handler, method, path, body, key string, status int) string {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Idempotency-Key", key)
	rec := httptest.NewRecorder()
	app.ServeHTTP(rec, req)
	if rec.Code != status {
		t.Fatalf("%s %s: want %d got %d %s", method, path, status, rec.Code, rec.Body.String())
	}
	return rec.Body.String()
}

func get(t *testing.T, app http.Handler, path string, status int) string {
	t.Helper()
	return request(t, app, "GET", path, "", "", status)
}

func post(t *testing.T, app http.Handler, path, body, key string, status int) string {
	t.Helper()
	return request(t, app, "POST", path, body, key, status)
}

func decode(t *testing.T, data string) state {
	t.Helper()
	var st state
	if err := json.Unmarshal([]byte(data), &st); err != nil {
		t.Fatal(err)
	}
	return st
}

func await(t *testing.T, app http.Handler, path, phase string) state {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for {
		st := decode(t, get(t, app, path, 200))
		if st.Phase == phase {
			return st
		}
		if time.Now().After(deadline) {
			t.Fatalf("want %s got %+v", phase, st)
		}
		time.Sleep(time.Millisecond)
	}
}

func TestRunIsolationFailureAndRestart(t *testing.T) {
	app := setup(t)
	b := "/api/rooms/b/broadcast"
	body := `{"scene":"orbit"}`
	first := decode(t, post(t, app, base, body, "one", 202))
	if first.Phase != "starting" || first.RunID == "" {
		t.Fatal(first)
	}
	if again := decode(t, post(t, app, base, body, "one", 202)); again.RunID != first.RunID {
		t.Fatal(again)
	}
	post(t, app, base, body, "two", 409)
	post(t, app, b, body, "one", 202)
	await(t, app, base, "live")
	await(t, app, b, "live")
	run := base + "/" + first.RunID
	if !strings.Contains(get(t, app, run+"/frame.svg", 200), "#97e5b5") {
		t.Fatal("wrong scene")
	}
	post(t, app, b+"/"+first.RunID+"/fail", "", "", 409)
	post(t, app, run+"/fail", "", "", 202)
	await(t, app, base, "failed")
	get(t, app, run+"/frame.svg", 404)
	if again := decode(t, post(t, app, base, body, "one", 202)); again.Phase != "failed" {
		t.Fatal("retry started another run")
	}
	second := decode(t, post(t, app, base, `{"scene":"relay"}`, "two", 202))
	await(t, app, base, "live")
	post(t, app, run+"/stop", "", "", 409)
	path := base + "/" + second.RunID + "/stop"
	post(t, app, path, "", "", 202)
	await(t, app, base, "ended")
	post(t, app, path, "", "", 202)
	post(t, app, base, body, "one", 409)
	if decode(t, get(t, app, b, 200)).Phase != "live" {
		t.Fatal("room b changed")
	}
}

func TestValidationAndEmbeddedUI(t *testing.T) {
	app := setup(t)
	for _, s := range []string{`{}`, `{"scene":"absent"}`, `{"scene":"orbit","foo":true}`, `{}{}`, strings.Repeat("x", 5000)} {
		post(t, app, base, s, "key", 400)
	}
	post(t, app, base, `{"scene":"orbit"}`, "", 400)
	get(t, app, "/api/rooms/missing/broadcast", 404)
	get(t, app, "/api/scenes/orbit/poster.svg", 200)
	get(t, app, "/api/scenes/missing/poster.svg", 404)
	get(t, app, "/web/studio.js", 200)
	get(t, app, "/web/studio.css", 200)
	if !strings.Contains(get(t, app, "/", 200), "Пульт эфира") {
		t.Fatal("missing UI")
	}
	if !strings.Contains(get(t, app, "/api/config", 200), `"profile":"local"`) {
		t.Fatal("wrong profile")
	}
}

func TestInvalidConfiguration(t *testing.T) {
	for _, cfg := range []station.Config{
		{}, {Rooms: []string{"a", "a"}}, {Rooms: []string{"/"}},
		{Rooms: []string{"a"}, Disable: []string{"typo"}}, {Rooms: []string{"a"}, Startup: -1},
	} {
		if _, err := station.New(cfg); err == nil {
			t.Errorf("accepted %+v", cfg)
		}
	}
}

func TestStudioAndViewer(t *testing.T) {
	app := setup(t)
	get(t, app, "/web/feed.js", 200)
	for _, path := range []string{"/studio", "/watch"} {
		get(t, app, path+"?room=invalid", 404)
	}
	host := get(t, app, "/studio?room=b", 200)
	viewer := get(t, app, "/watch?room=b", 200)
	if !strings.Contains(host, `href="/watch?room=b"`) || !strings.Contains(host, `data-role="host"`) {
		t.Fatal("missing room-specific viewer link or host role")
	}
	if !strings.Contains(viewer, `data-role="viewer"`) || !strings.Contains(viewer, `data-room="b"`) {
		t.Fatal("wrong viewer role or room")
	}
	for _, id := range []string{"room", "scene", "toggle", "fail", "watch"} {
		selector := `id="` + id + `"`
		if !strings.Contains(host, selector) || strings.Contains(viewer, selector) {
			t.Errorf("expected %s on host page only", selector)
		}
	}
}

func TestInitialEventAndDisconnect(t *testing.T) {
	app := setup(t)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	req := httptest.NewRequestWithContext(ctx, "GET", "/api/rooms/a/events", nil)
	rec := httptest.NewRecorder()
	app.ServeHTTP(rec, req)
	if !rec.Flushed || !strings.HasPrefix(rec.Body.String(), "data: ") || !strings.Contains(rec.Body.String(), `"phase":"idle"`) {
		t.Fatal(rec.Body.String())
	}
}

func assertNoChat(t *testing.T, app http.Handler) {
	t.Helper()
	for _, p := range []string{"/modules/chat", "/api/rooms/a/messages", "/api/rooms/a/messages/events"} {
		get(t, app, p, 404)
	}
	post(t, app, "/api/rooms/a/messages", `{"text":"ignored"}`, "", 404)
	if strings.Contains(get(t, app, "/", 200), "modules/chat") || strings.Contains(get(t, app, "/api/config", 200), "chat") {
		t.Fatal("disabled module visible")
	}
}
