package access

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const origin = "https://station.example.org"

func setup(t *testing.T) (*Store, *http.ServeMux) {
	t.Helper()
	s, err := Open(t.TempDir(), origin, func(string) {})
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	s.Mount(mux, func(http.ResponseWriter, *http.Request) bool { return false })
	return s, mux
}
func call(mux *http.ServeMux, action, token, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest("POST", origin+"/api/access/"+action, strings.NewReader(body))
	r.Header.Set("Origin", origin)
	r.AddCookie(&http.Cookie{Name: "__Host-station_session", Value: token})
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	return w
}
func TestSetupLinkAndOrigin(t *testing.T) {
	s, mux := setup(t)
	link, _ := s.Issue(false)
	replacement, _ := s.Issue(false)
	start := func(link string) *httptest.ResponseRecorder {
		_, token, _ := strings.Cut(link, "#register=")
		return call(mux, "begin", "", `{"kind":"register","invite":"`+token+`"}`)
	}
	if start(link).Code != 403 {
		t.Fatal("replaced link accepted")
	}
	w := start(replacement)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"userVerification":"required"`) || !strings.Contains(w.Body.String(), `"residentKey":"required"`) {
		t.Fatal(w.Code, w.Body.String())
	}
	if c := w.Result().Cookies()[0]; !c.Secure || !c.HttpOnly || c.SameSite != http.SameSiteStrictMode {
		t.Fatal("unsafe cookie")
	}
	s.deadline = time.Now().Add(-time.Second)
	if start(replacement).Code != 403 {
		t.Fatal("expired link accepted")
	}
	r := httptest.NewRequest("POST", origin+"/api/access/begin", strings.NewReader(`{"kind":"login"}`))
	r.Header.Set("Origin", "https://other.example.org")
	w = httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatal("unexpected origin")
	}
}
func TestGrantAndSessionBoundaries(t *testing.T) {
	s, mux := setup(t)
	until := time.Now().Add(time.Hour)
	err := s.change(func(d *state) error {
		d.Owner = "owner"
		d.People["owner"] = &Person{ID: "owner", Keys: []Key{{ID: "one"}}}
		d.People["host1"] = &Person{ID: "host1", Until: until}
		for session, person := range map[string]string{"a": "owner", "b": "host1", "c": "host1"} {
			d.Sessions[hash("secret-"+session)] = Session{ID: session, Person: person, Until: until}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	restarted, err := Open(filepath.Dir(s.file), origin, func(string) {})
	if err != nil || !restarted.ValidSession("a") {
		t.Fatal("session lost at restart", err)
	}
	if _, err := Open(filepath.Dir(s.file), "https://elsewhere.example.org", func(string) {}); err == nil {
		t.Fatal("unexpected origin accepted on restart")
	}
	data, _ := os.ReadFile(s.file)
	if strings.Contains(string(data), "secret-") {
		t.Fatal("raw token in storage")
	}
	for _, in := range []command{{Action: "invite", Name: "Test", Until: until}, {Action: "revoke", ID: "owner"}, {Action: "session", ID: "a"}, {Action: "remove-key", ID: "one"}} {
		in.Revision = s.data.Revision
		b, _ := json.Marshal(in)
		if call(mux, "manage", "secret-b", string(b)).Code < 400 {
			t.Fatalf("host escalation: %s", in.Action)
		}
	}
	if call(mux, "manage", "secret-a", `{"action":"remove-key","id":"one","revision":1}`).Code != 403 {
		t.Fatal("removed last key")
	}
	if call(mux, "manage", "secret-a", `{"action":"revoke","id":"host1","revision":0}`).Code != 409 {
		t.Fatal("accepted stale write")
	}
	if call(mux, "manage", "secret-a", `{"action":"revoke","id":"host1","revision":1}`).Code != 200 {
		t.Fatal("revocation failed")
	}
	if !s.ValidSession("a") || s.ValidSession("b") || s.ValidSession("c") {
		t.Fatal("wrong sessions revoked")
	}
	if _, p := s.data.lookup("a"); p != nil {
		t.Fatal("public ID used as a bearer token")
	}
	s.data.People["owner"].Until = time.Now().Add(-time.Second)
	if s.ValidSession("a") {
		t.Fatal("expired grant still valid")
	}
}
