package studio

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
)

type controlledMedia struct{ ready chan func() }

func (m controlledMedia) Run(ctx context.Context, job broadcast.Job, ready func()) error {
	m.ready <- ready
	<-ctx.Done()
	return nil
}

func (m controlledMedia) Token(run, role string) (string, error) { return run + "/" + role, nil }

func TestStudioLifecycle(t *testing.T) {
	m := controlledMedia{make(chan func(), 1)}
	s := New(Config{Web: fstest.MapFS{}, StudioKey: "test-studio", Secure: true}, m)
	defer s.Close()
	post := func(path, body string, cookie *http.Cookie, status int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest("POST", path, strings.NewReader(body))
		r.Header.Set("Idempotency-Key", "test-start")
		if cookie != nil {
			r.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s: got %d, want %d", path, w.Code, status)
		}
		return w
	}
	value := func(w *httptest.ResponseRecorder, key string) string {
		t.Helper()
		var result map[string]string
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil || result[key] == "" {
			t.Fatalf("missing %s", key)
		}
		return result[key]
	}
	post("/api/studio/start", "", nil, 403)
	post("/api/login", `{"key":"wrong"}`, nil, 403)
	host := post("/api/login", `{"key":"test-studio"}`, nil, 204).Result().Cookies()[0]
	if !host.HttpOnly || !host.Secure {
		t.Fatal("invalid cookie policy")
	}
	id := value(post("/api/studio/start", "", host, 200), "runId")
	prefix := "/api/studio/" + id
	post("/api/viewer", "", nil, 409)
	post(prefix+"/invite", "", host, 409)
	ready := <-m.ready
	ready()
	if value(post("/api/viewer", "", nil, 200), "token") != id+"/viewer" {
		t.Fatal("wrong viewer role")
	}
	post(prefix+"/resume", "", nil, 403)
	post(prefix+"/resume", "", host, 200)
	post("/api/studio/stale/stop", "", host, 409)
	post(prefix+"/invite", "", nil, 403)
	issue := func() string { return `{"code":"` + value(post(prefix+"/invite", "", host, 201), "code") + `"}` }
	expired := issue()
	s.invite.expires = time.Now().Add(-time.Minute)
	post("/api/guest", expired, nil, 403)
	old := issue()
	code := issue()
	post("/api/guest", old, nil, 403)
	guest := post("/api/guest", code, nil, 200).Result().Cookies()[0]
	post("/api/guest", code, nil, 403)
	post("/api/guest", "{}", guest, 200)
	post(prefix+"/stop", "", guest, 403)
	chat := "/api/rooms/studio/messages"
	post(chat, `{"text":"test","role":"host"}`, guest, 400)
	post(chat, `{"text":"test","role":"guest"}`, guest, 201)
	post(chat, `{"text":"test","role":"viewer"}`, nil, 201)
	post(prefix+"/stop", "", host, 202)
	post("/api/guest", "{}", guest, 409)
	post("/api/viewer", "", nil, 409)
	post(chat, `{"text":"test","role":"guest"}`, guest, 400)
}
