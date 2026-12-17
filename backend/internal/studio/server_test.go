package studio

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/shanth1/podcaster/station/internal/wire"
)

type controlledMedia struct{}

func (controlledMedia) CloseCall(string) error { return nil }

func (m controlledMedia) Token(run, role string) (string, error) { return run + "/" + role, nil }

func TestStudioLifecycle(t *testing.T) {
	m := controlledMedia{}
	s := New(Config{Web: fstest.MapFS{}, StudioKey: "test-studio", Secure: true, Room: "studio", Chat: true}, m, "", "", t.TempDir())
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
	post("/api/studio/join", "", nil, 403)
	client := "12345678-1234-1234-1234-123456789012"
	post("/api/studio/source", `{"client":"`+client+`","claim":true}`, host, 200)
	post("/api/studio/join", `{"client":"`+client+`"}`, host, 200)
	otherClient := "12345678-1234-1234-1234-123456789013"
	other := post("/api/studio/source", `{"client":"`+otherClient+`","claim":true}`, host, 200)
	var ownership struct {
		Active bool `json:"active"`
		Owned  bool `json:"owned"`
	}
	if err := json.Unmarshal(other.Body.Bytes(), &ownership); err != nil || !ownership.Active || ownership.Owned {
		t.Fatal("second publisher claimed the host source", other.Body.String())
	}
	post("/api/studio/join", `{"client":"`+otherClient+`"}`, host, 409)
	post("/api/studio/invite", "", nil, 403)
	issue := func() string { return `{"code":"` + value(post("/api/studio/invite", "", host, 201), "code") + `"}` }
	expired := issue()
	s.invite.Expires = time.Now().Add(-time.Minute)
	post("/api/guest", expired, nil, 403)
	old := issue()
	code := issue()
	post("/api/guest", old, nil, 403)
	guest := post("/api/guest", code, nil, 200).Result().Cookies()[0]
	post("/api/guest", code, nil, 403)
	post("/api/guest", "{}", guest, 200)
	var st struct{ RunID string }
	post("/api/studio/start", "", host, 503)
	if _, err := s.bus.Poll(t.Context(), &wire.Worker{Id: "test-worker"}); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(post("/api/studio/start", "", host, 202).Body.Bytes(), &st); err != nil || st.RunID == "" {
		t.Fatal("no run")
	}
	prefix := "/api/studio/" + st.RunID
	post("/api/studio/stale/stop", "", host, 409)
	post("/api/studio/close", "", host, 409)
	post(prefix+"/stop", "", guest, 403)
	post("/api/studio/mix", "{}", guest, 403)
	post("/api/studio/mix", `{"scene":"bad","revision":1}`, host, 409)
	post("/api/studio/mix", `{"scene":"cube","revision":1,"host":100,"guest":0}`, host, 200)
	chat := "/api/rooms/studio/broadcast/" + st.RunID + "/messages"
	post(chat, `{"text":"test","role":"host"}`, guest, 400)
	post(chat, `{"text":"test","role":"guest"}`, guest, 201)
	post(chat, `{"text":"test","role":"viewer"}`, nil, 201)
	post(prefix+"/stop", "", host, 202)
	post("/api/guest", "{}", guest, 200)
}
func TestPreviewAccessAndChatRuns(t *testing.T) {
	s := New(Config{Web: fstest.MapFS{}, StudioKey: "host", Room: "studio", Chat: true}, controlledMedia{}, "", "", t.TempDir())
	defer s.Close()
	send := func(method, path, body, key string, cookie *http.Cookie, want int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		if key != "" {
			r.Header.Set("Idempotency-Key", key)
		}
		if cookie != nil {
			r.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s: got %d, want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	host := send("POST", "/api/login", `{"key":"host"}`, "", nil, 204).Result().Cookies()[0]
	if _, err := s.bus.Poll(t.Context(), &wire.Worker{Id: "worker"}); err != nil {
		t.Fatal(err)
	}
	var st struct {
		RunID string `json:"runId"`
	}
	if err := json.Unmarshal(send("POST", "/api/studio/prepare", `{}`, "prepare-a", host, 202).Body.Bytes(), &st); err != nil || st.RunID == "" {
		t.Fatal("no preview run", err)
	}
	var job *wire.Job
	var err error
	for range 500 {
		job, err = s.bus.Poll(t.Context(), &wire.Worker{Id: "worker"})
		if err == nil && job.Id == st.RunID {
			break
		}
		time.Sleep(time.Millisecond)
	}
	if err != nil || job == nil || job.Id != st.RunID {
		t.Fatal("preview was not assigned", job, err)
	}
	segment := make([]byte, 188)
	segment[0] = 0x47
	for sequence := uint64(0); sequence < 2; sequence++ {
		if _, err := s.bus.Report(t.Context(), &wire.Output{Id: job.Id, Lease: job.Lease, Sequence: sequence, Segment: segment, Applied: job.Revision}); err != nil {
			t.Fatal(err)
		}
	}
	deadline := time.Now().Add(time.Second)
	for {
		current, _, _ := s.runs.Snapshot("studio")
		if current.Phase == "ready" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("preview not ready", current)
		}
		time.Sleep(time.Millisecond)
	}
	send("GET", "/api/studio/preview/"+st.RunID+"/index.m3u8", "", "", nil, 403)
	send("GET", "/api/studio/preview/"+st.RunID+"/index.m3u8", "", "", host, 200)
	send("GET", "/api/program/"+st.RunID+"/index.m3u8", "", "", nil, 404)
	send("POST", "/api/studio/start", `{}`, "publish-a", host, 202)
	chatA := "/api/rooms/studio/broadcast/" + st.RunID + "/messages"
	send("POST", chatA, `{"text":"first","role":"host"}`, "", host, 201)
	send("POST", "/api/studio/"+st.RunID+"/stop", `{}`, "stop-a", host, 202)
	for {
		current, _, _ := s.runs.Snapshot("studio")
		if current.Phase == "ended" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("first preview did not stop", current)
		}
		time.Sleep(time.Millisecond)
	}
	send("GET", chatA, "", "", host, 404)
	var next struct {
		RunID string `json:"runId"`
	}
	if err := json.Unmarshal(send("POST", "/api/studio/start", `{}`, "start-b", host, 202).Body.Bytes(), &next); err != nil || next.RunID == st.RunID {
		t.Fatal("invalid next run", next, err)
	}
	send("GET", chatA, "", "", host, 404)
	send("POST", chatA, `{"text":"stale","role":"host"}`, "", host, 409)
	chatB := "/api/rooms/studio/broadcast/" + next.RunID + "/messages"
	if body := send("GET", chatB, "", "", host, 200).Body.String(); strings.Contains(body, "first") || strings.Contains(body, "stale") {
		t.Fatal("chat crossed runs", body)
	}
	send("POST", "/api/studio/"+next.RunID+"/stop", `{}`, "stop-b", host, 202)
}

func TestChatLimit(t *testing.T) {
	var l limiter
	now := time.Unix(25, 0)
	req := httptest.NewRequest("POST", "/", nil)
	for i := 0; i < 8; i++ {
		if !l.allow(req, false, now) {
			t.Fatal("early rejection")
		}
	}
	if l.allow(req, false, now) || !l.allow(req, false, now.Add(5*time.Second)) {
		t.Fatal("window not respected")
	}
}

func TestPrivateArchiveAndPass(t *testing.T) {
	s := New(Config{StudioKey: "host-key", WatchKey: "watch-key", Room: "studio"}, controlledMedia{}, "", "", t.TempDir())
	defer s.Close()
	send := func(method, path, body string, c *http.Cookie, want int) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		if c != nil {
			r.AddCookie(c)
		}
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s: got %d want %d", path, w.Code, want)
		}
		return w
	}
	host := send("POST", "/api/login", `{"key":"host-key"}`, nil, 204).Result().Cookies()[0]
	send("GET", "/api/studio/recordings", "", host, 200)
	send("POST", "/api/studio/viewers", `{"mode":"invite"}`, host, 201)
	pass := send("POST", "/api/login", `{"key":"`+s.viewerInvite.Pin+`","viewer":true}`, nil, 204).Result().Cookies()[0]
	send("GET", "/api/desk", "", pass, 200)
	send("GET", "/api/studio/recordings", "", pass, 403)
	send("POST", "/api/studio/viewers", `{"mode":"private"}`, host, 204)
	send("GET", "/api/desk", "", pass, 403)
	send("POST", "/api/studio/viewers", `{"mode":"public"}`, host, 204)
	send("POST", "/api/studio/viewers", `{"mode":"invite"}`, host, 409)
	send("GET", "/api/desk", "", nil, 200)
	send("POST", "/api/studio/invite", "", host, 201)
	pin := s.invite.Pin
	send("POST", "/api/studio/revoke", "", host, 204)
	send("POST", "/api/guest", `{"code":"`+pin+`"}`, nil, 403)
}

func TestRadioTemplate(t *testing.T) {
	web := fstest.MapFS{
		"index.html": {Data: []byte("Station")},
		"radio.html": {Data: []byte("Radio")},
	}
	s := New(Config{Web: web, StudioKey: "private", WatchKey: "closed", Room: "studio"}, controlledMedia{}, "", "", t.TempDir())
	defer s.Close()
	for path, page := range map[string]string{"/radio": "Radio", "/guest": "Station", "/studio": "Station"} {
		w := httptest.NewRecorder()
		s.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 200 || w.Body.String() != page || len(w.Result().Cookies()) > 0 {
			t.Errorf("unexpected entry point for %s: %d %q", path, w.Code, w.Body.String())
		}
	}
}
