package studio

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/fstest"
	"time"

	"github.com/shanth1/podcaster/station/internal/auth"
	"github.com/shanth1/podcaster/station/internal/room"
	"github.com/shanth1/podcaster/station/internal/wire"
)

type controlledMedia struct {
	mu           sync.Mutex
	disconnected []string
	tokenErr     error
	closeErr     error
}

func (m *controlledMedia) CloseCall(string) error { return m.closeErr }
func (m *controlledMedia) DisconnectParticipant(call, identity string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.disconnected = append(m.disconnected, call+"/"+identity)
	return nil
}
func (m *controlledMedia) SessionToken(run, identity, role, session string) (string, error) {
	if m.tokenErr != nil {
		return "", m.tokenErr
	}
	return run + "/" + identity + "/" + role, nil
}

type sharingState struct {
	Call    room.CallSnapshot   `json:"call"`
	Viewers room.ViewerSnapshot `json:"viewers"`
}

var requestSequence atomic.Uint64

func apiRequest(t *testing.T, s *Server, method, path, body string, cookie *http.Cookie, want int) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	if method == "POST" {
		r.Header.Set("Idempotency-Key", jsonNumber(requestSequence.Add(1)))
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

func decodeResponse[T any](t *testing.T, w *httptest.ResponseRecorder) T {
	t.Helper()
	var value T
	if err := json.Unmarshal(w.Body.Bytes(), &value); err != nil {
		t.Fatalf("invalid response %q: %v", w.Body.String(), err)
	}
	return value
}

func hostCookie(t *testing.T, s *Server, key string) *http.Cookie {
	t.Helper()
	return apiRequest(t, s, "POST", "/api/login", `{"key":"`+key+`"}`, nil, 204).Result().Cookies()[0]
}

func currentSharing(t *testing.T, s *Server, host *http.Cookie) sharingState {
	t.Helper()
	return decodeResponse[sharingState](t, apiRequest(t, s, "GET", "/api/studio/sharing", "", host, 200))
}

func closeRequest(call room.CallSnapshot) string {
	return `{"id":"` + call.ID + `","revision":` + jsonNumber(call.Revision) + `}`
}

func issueGuest(t *testing.T, s *Server, host *http.Cookie) (auth.Invitation, sharingState) {
	t.Helper()
	before := currentSharing(t, s, host)
	body := `{"revision":` + jsonNumber(before.Call.Revision) + `}`
	next := decodeResponse[sharingState](t, apiRequest(t, s, "POST", "/api/studio/invite", body, host, 200))
	for _, offer := range next.Call.Invitations {
		known := false
		for _, previous := range before.Call.Invitations {
			known = known || previous.ID == offer.ID
		}
		if !known {
			return offer, next
		}
	}
	t.Fatal("new invitation missing")
	return auth.Invitation{}, next
}

func jsonNumber(value uint64) string {
	data, _ := json.Marshal(value)
	return string(data)
}

func redeemGuest(t *testing.T, s *Server, code string, existing *http.Cookie, want int) (*http.Cookie, room.Guest) {
	t.Helper()
	w := apiRequest(t, s, "POST", "/api/guest", `{"code":"`+code+`"}`, existing, want)
	if want != 200 {
		return nil, room.Guest{}
	}
	response := decodeResponse[struct {
		Guest room.Guest `json:"guest"`
	}](t, w)
	for _, cookie := range w.Result().Cookies() {
		if cookie.Name == "station_guest" {
			return cookie, response.Guest
		}
	}
	if existing != nil {
		return existing, response.Guest
	}
	t.Fatal("guest cookie missing")
	return nil, room.Guest{}
}

func TestStudioLifecycle(t *testing.T) {
	media := &controlledMedia{}
	s := New(Config{Web: fstest.MapFS{}, StudioKey: "test-studio", WatchKey: "watch", Secure: true, Room: "studio", Chat: true}, media, "", "", t.TempDir())
	defer s.Close()
	post := func(path, body string, cookie *http.Cookie, status int) *httptest.ResponseRecorder {
		return apiRequest(t, s, "POST", path, body, cookie, status)
	}
	post("/api/studio/start", "", nil, 403)
	post("/api/login", `{"key":"wrong"}`, nil, 403)
	host := hostCookie(t, s, "test-studio")
	if !host.HttpOnly || !host.Secure {
		t.Fatal("invalid cookie policy")
	}
	post("/api/studio/join", "", nil, 403)
	client := "12345678-1234-1234-1234-123456789012"
	post("/api/studio/source", `{"client":"`+client+`","claim":true}`, host, 200)
	join := decodeResponse[TicketResponse](t, post("/api/studio/join", `{"client":"`+client+`"}`, host, 200))
	if join.Identity != "host" || join.ExpiresAt == "" {
		t.Fatal("invalid host ticket", join)
	}
	otherClient := "12345678-1234-1234-1234-123456789013"
	other := post("/api/studio/source", `{"client":"`+otherClient+`","claim":true}`, host, 200)
	ownership := decodeResponse[sourceState](t, other)
	if !ownership.Active || ownership.Owned {
		t.Fatal("second publisher claimed the host source")
	}
	post("/api/studio/join", `{"client":"`+otherClient+`"}`, host, 409)
	post("/api/studio/invite", `{"revision":1}`, nil, 403)
	firstOffer, _ := issueGuest(t, s, host)
	secondOffer, _ := issueGuest(t, s, host)
	firstCookie, first := redeemGuest(t, s, firstOffer.Code, nil, 200)
	secondCookie, second := redeemGuest(t, s, secondOffer.Code, nil, 200)
	if first.Identity == second.Identity {
		t.Fatal("guests share an identity")
	}
	apiRequest(t, s, "GET", "/api/desk", "", &http.Cookie{Name: "station_guest", Value: first.ID}, 403)
	apiRequest(t, s, "GET", "/api/desk", "", &http.Cookie{Name: "station_guest", Value: strings.Replace(firstCookie.Value, first.ID, second.ID, 1)}, 403)
	repeated, repeatedGuest := redeemGuest(t, s, firstOffer.Code, firstCookie, 200)
	if repeated != firstCookie || repeatedGuest.ID != first.ID {
		t.Fatal("original invitation URL did not resume")
	}
	redeemGuest(t, s, firstOffer.Code, nil, 403)
	for index, item := range []struct {
		cookie *http.Cookie
		guest  room.Guest
	}{{firstCookie, first}, {secondCookie, second}} {
		clientID := "12345678-1234-1234-1234-12345678901" + string(rune('2'+index))
		post("/api/guest/source", `{"client":"`+clientID+`","claim":true}`, item.cookie, 200)
		ticket := decodeResponse[TicketResponse](t, post("/api/guest/join", `{"client":"`+clientID+`"}`, item.cookie, 200))
		if ticket.Identity != item.guest.Identity {
			t.Fatal("wrong guest ticket identity", ticket)
		}
	}
	post("/api/studio/start", "", host, 503)
	if _, err := s.bus.Poll(t.Context(), &wire.Worker{Protocol: wire.Protocol, Id: "test-worker"}); err != nil {
		t.Fatal(err)
	}
	st := decodeResponse[struct{ RunID string }](t, post("/api/studio/start", "", host, 202))
	if st.RunID == "" {
		t.Fatal("no run")
	}
	prefix := "/api/studio/" + st.RunID
	post("/api/studio/stale/stop", "", host, 409)
	post("/api/studio/close", closeRequest(currentSharing(t, s, host).Call), host, 409)
	post(prefix+"/stop", "", firstCookie, 403)
	post("/api/studio/mix", "{}", firstCookie, 403)
	chat := "/api/rooms/studio/broadcast/" + st.RunID + "/messages"
	post(chat, `{"text":"spoof","role":"host"}`, firstCookie, 400)
	post(chat, `{"text":"first","identity":"host"}`, firstCookie, 400)
	post(chat, `{"text":"first","authorId":"`+second.ID+`"}`, firstCookie, 400)
	post(chat, `{"text":"first"}`, firstCookie, 201)
	post(chat, `{"text":"second"}`, secondCookie, 201)
	history := apiRequest(t, s, "GET", chat, "", secondCookie, 200).Body.String()
	if strings.Contains(history, firstCookie.Value) || !strings.Contains(history, first.ID) {
		t.Fatal("chat must contain only the public author ID")
	}
	beforeKick := currentSharing(t, s, host)
	if !s.AcceptSignal(beforeKick.Call.ID, first.Identity, "") || s.AcceptSignal("other", first.Identity, "") {
		t.Fatal("incorrect live membership check")
	}
	post("/api/studio/kick", `{"id":"`+first.ID+`","revision":`+jsonNumber(beforeKick.Call.Revision)+`}`, host, 200)
	if s.AcceptSignal(beforeKick.Call.ID, first.Identity, "") || !s.AcceptSignal(beforeKick.Call.ID, second.Identity, "") {
		t.Fatal("signal authorization did not follow targeted removal")
	}
	post("/api/guest", "{}", firstCookie, 403)
	post("/api/guest", "{}", secondCookie, 200)
	post(chat, `{"text":"after kick"}`, firstCookie, 403)
	post(chat, `{"text":"after kick"}`, secondCookie, 201)
	if len(media.disconnected) != 1 || media.disconnected[0] != beforeKick.Call.ID+"/"+first.Identity {
		t.Fatal("kick removed the wrong participant", media.disconnected)
	}
	post(prefix+"/stop", "", host, 202)
}

type TicketResponse struct {
	Identity  string `json:"identity"`
	ExpiresAt string `json:"expiresAt"`
}

func TestMediaFailureKeepsMembershipAndReportsCleanup(t *testing.T) {
	media := &controlledMedia{}
	s := New(Config{Web: fstest.MapFS{}, StudioKey: "host", WatchKey: "watch", Room: "studio"}, media, "", "", t.TempDir())
	defer s.Close()
	host := hostCookie(t, s, "host")
	offer, _ := issueGuest(t, s, host)
	cookie, guest := redeemGuest(t, s, offer.Code, nil, 200)
	client := "12345678-1234-1234-1234-123456789012"
	apiRequest(t, s, "POST", "/api/guest/source", `{"client":"`+client+`","claim":true}`, cookie, 200)
	media.tokenErr = errors.New("unavailable")
	apiRequest(t, s, "POST", "/api/guest/join", `{"client":"`+client+`"}`, cookie, 503)
	_, repeated := redeemGuest(t, s, offer.Code, cookie, 200)
	if repeated.ID != guest.ID {
		t.Fatal("ticket failure replaced membership")
	}
	media.tokenErr = nil
	apiRequest(t, s, "POST", "/api/guest/join", `{"client":"`+client+`"}`, cookie, 200)
	media.closeErr = errors.New("cleanup failed")
	apiRequest(t, s, "POST", "/api/studio/close", closeRequest(currentSharing(t, s, host).Call), host, 503)
}

func TestPreviewAccessAndChatRuns(t *testing.T) {
	s := New(Config{Web: fstest.MapFS{}, StudioKey: "host", Room: "studio", Chat: true}, &controlledMedia{}, "", "", t.TempDir())
	defer s.Close()
	send := func(method, path, body, key string, cookie *http.Cookie, want int) *httptest.ResponseRecorder {
		return apiRequest(t, s, method, path, body, cookie, want)
	}
	host := hostCookie(t, s, "host")
	if _, err := s.bus.Poll(t.Context(), &wire.Worker{Protocol: wire.Protocol, Id: "worker"}); err != nil {
		t.Fatal(err)
	}
	st := decodeResponse[struct {
		RunID string `json:"runId"`
	}](t, send("POST", "/api/studio/prepare", `{}`, "prepare-a", host, 202))
	var job *wire.Job
	var err error
	for range 500 {
		job, err = s.bus.Poll(t.Context(), &wire.Worker{Protocol: wire.Protocol, Id: "worker"})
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
	send("POST", chatA, `{"text":"first"}`, "", host, 201)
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
	next := decodeResponse[struct {
		RunID string `json:"runId"`
	}](t, send("POST", "/api/studio/start", `{}`, "start-b", host, 202))
	if next.RunID == st.RunID {
		t.Fatal("invalid next run", next)
	}
	send("GET", chatA, "", "", host, 404)
	send("POST", chatA, `{"text":"stale"}`, "", host, 409)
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
	for range 8 {
		if !l.allow(req, false, now) {
			t.Fatal("early rejection")
		}
	}
	if l.allow(req, false, now) || !l.allow(req, false, now.Add(5*time.Second)) {
		t.Fatal("window not respected")
	}
}

func TestViewerAccessAndGuestRevoke(t *testing.T) {
	s := New(Config{StudioKey: "host-key", WatchKey: "watch-key", Room: "studio"}, &controlledMedia{}, "", "", t.TempDir())
	defer s.Close()
	send := func(method, path, body string, c *http.Cookie, want int) *httptest.ResponseRecorder {
		return apiRequest(t, s, method, path, body, c, want)
	}
	host := hostCookie(t, s, "host-key")
	send("GET", "/api/studio/recordings", "", host, 200)
	sharing := decodeResponse[sharingState](t, send("POST", "/api/studio/viewers/invite", `{"revision":1}`, host, 200))
	offer := sharing.Viewers.Invitation
	if offer == nil {
		t.Fatal("viewer invitation missing")
	}
	pass := send("POST", "/api/login", `{"key":"`+offer.Pin+`","viewer":true}`, nil, 204).Result().Cookies()[0]
	send("GET", "/api/desk", "", pass, 200)
	send("GET", "/api/studio/recordings", "", pass, 403)
	sharing = decodeResponse[sharingState](t, send("POST", "/api/studio/viewers/revoke", `{"revision":2,"sessions":false}`, host, 200))
	send("GET", "/api/desk", "", pass, 200)
	sharing = decodeResponse[sharingState](t, send("POST", "/api/studio/viewers", `{"mode":"open","revision":3}`, host, 200))
	send("GET", "/api/desk", "", nil, 200)
	sharing = decodeResponse[sharingState](t, send("POST", "/api/studio/viewers", `{"mode":"code","revision":4}`, host, 200))
	send("GET", "/api/desk", "", nil, 403)
	send("POST", "/api/studio/viewers/invite", `{"revision":5}`, host, 200)
	guestOffer, _ := issueGuest(t, s, host)
	send("POST", "/api/studio/revoke", `{"id":"`+guestOffer.ID+`","revision":2}`, host, 200)
	send("POST", "/api/guest", `{"code":"`+guestOffer.Pin+`"}`, nil, 403)
}

func TestRadioTemplate(t *testing.T) {
	web := fstest.MapFS{
		"index.html": {Data: []byte("Station")},
		"radio.html": {Data: []byte("Radio")},
	}
	s := New(Config{Web: web, StudioKey: "private", WatchKey: "closed", Room: "studio"}, &controlledMedia{}, "", "", t.TempDir())
	defer s.Close()
	for path, page := range map[string]string{"/radio": "Radio", "/guest": "Station", "/studio": "Station"} {
		w := httptest.NewRecorder()
		s.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 200 || w.Body.String() != page || len(w.Result().Cookies()) > 0 {
			t.Errorf("unexpected entry point for %s: %d %q", path, w.Code, w.Body.String())
		}
	}
}

func TestGuestRequestsStayBoundToTab(t *testing.T) {
	s := New(Config{StudioKey: "host", Room: "studio", Chat: true}, &controlledMedia{}, "", "", t.TempDir())
	defer s.Close()
	host := hostCookie(t, s, "host")
	offer, state := issueGuest(t, s, host)
	first, guest := redeemGuest(t, s, offer.Code, nil, 200)
	otherOffer, _ := issueGuest(t, s, host)
	other, _ := redeemGuest(t, s, otherOffer.Pin, nil, 200)
	current := currentSharing(t, s, host)
	apiRequest(t, s, "POST", "/api/studio/kick", `{"id":"`+guest.ID+`","revision":`+jsonNumber(current.Call.Revision)+`}`, host, 200)
	// An unrelated open viewer grant or a new cookie in another tab must not
	// make an old tab the owner of the next guest's devices or chat identity.
	for _, cookie := range []*http.Cookie{first, other} {
		for _, path := range []string{"/api/guest/source", "/api/guest/join", "/api/rooms/studio/broadcast/old/messages"} {
			r := httptest.NewRequest("POST", path, strings.NewReader("{}"))
			r.AddCookie(cookie)
			r.Header.Set("X-Studio-Membership", guest.ID)
			r.Header.Set("X-Studio-Call", state.Call.ID)
			w := httptest.NewRecorder()
			s.ServeHTTP(w, r)
			if w.Code != 403 || !strings.Contains(w.Body.String(), "kicked") {
				t.Fatalf("%s: %d %s", path, w.Code, w.Body.String())
			}
		}
	}
	apiRequest(t, s, "POST", "/api/guest/join", `{}`, first, 403)
	redeemGuest(t, s, offer.Pin, first, 403)
	apiRequest(t, s, "POST", "/api/studio/close", closeRequest(current.Call), host, 409)
	redeemGuest(t, s, otherOffer.Pin, other, 200)
	apiRequest(t, s, "POST", "/api/studio/close", closeRequest(currentSharing(t, s, host).Call), host, 204)
	r := httptest.NewRequest("GET", "/api/desk", nil)
	r.AddCookie(other)
	r.Header.Set("X-Studio-Membership", guest.ID)
	r.Header.Set("X-Studio-Call", state.Call.ID)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != 403 || !strings.Contains(w.Body.String(), "call_closed") {
		t.Fatal("wrong close reason", w.Body.String())
	}
}

func TestViewerModeConflictAndProtectedRoutes(t *testing.T) {
	s := New(Config{StudioKey: "host", WatchKey: "watch", Room: "studio", Chat: true}, &controlledMedia{}, "", "", t.TempDir())
	defer s.Close()
	host := hostCookie(t, s, "host")
	post := func(body string, status int) {
		t.Helper()
		apiRequest(t, s, "POST", "/api/studio/viewers", body, host, status)
	}
	post(`{"revision":1,"mode":"open"}`, 200)
	post(`{"revision":1,"mode":"code"}`, 409)
	if currentSharing(t, s, host).Viewers.Mode != "open" {
		t.Fatal("stale policy replaced current mode")
	}
	aliases := map[string]bool{}
	for range 2 {
		cookie := apiRequest(t, s, "GET", "/api/config", "", nil, 200).Result().Cookies()[0]
		req := httptest.NewRequest("GET", "/api/desk", nil)
		req.AddCookie(cookie)
		author, ok := s.author(req)
		if !ok || author.Role != "viewer" || author.Name == "" || aliases[author.ID] {
			t.Fatal("missing or duplicate viewer identity")
		}
		aliases[author.ID] = true
	}
	post(`{"revision":2,"mode":"code"}`, 200)
	apiRequest(t, s, "POST", "/api/login", `{"viewer":true,"key":"wrong"}`, nil, 403)
	for _, path := range []string{"/api/desk", "/api/rooms/studio/broadcast", "/api/rooms/studio/events", "/api/rooms/studio/broadcast/test/messages", "/api/rooms/studio/broadcast/test/messages/events", "/api/program/test/index.m3u8", "/api/program/test/0.ts"} {
		apiRequest(t, s, "GET", path, "", nil, 403)
	}
	apiRequest(t, s, "POST", "/api/presence", "{}", nil, 403)
}
