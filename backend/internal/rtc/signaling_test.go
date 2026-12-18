package rtc

import (
	"crypto/rand"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
)

func TestSignalRevalidatesSignedTickets(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Cookie") != "" {
			t.Error("forwarded Studio cookie")
		}
		w.WriteHeader(204)
	}))
	defer upstream.Close()
	target, _ := url.Parse(upstream.URL)
	bridge := New(upstream.URL, "studio", rand.Text()+rand.Text())
	ticket, err := bridge.Token("current", "guest-one", "guest")
	if err != nil {
		t.Fatal(err)
	}
	renderer, err := bridge.Token("current", "renderer", "renderer")
	if err != nil {
		t.Fatal(err)
	}
	active := true
	handler := bridge.Signaling(http.NotFoundHandler(), target, func(call, id, session string) bool {
		return call == "current" && (id == "renderer" || id == "host" && active && session == "current-session" || active && id == "guest-one")
	})
	check := func(path, query, header string, want int) {
		t.Helper()
		r := httptest.NewRequest("GET", path, nil)
		r.URL.RawQuery = query
		if header != "" {
			r.Header.Set("Authorization", "Bearer "+header)
		}
		r.AddCookie(&http.Cookie{Name: "station_guest", Value: "private"})
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s: got %d want %d", path, w.Code, want)
		}
	}
	query := "access_token=" + ticket
	check("/rtc", query, "", 204)
	check("/rtc/v1", query, "", 204)
	check("/rtc/validate", "", renderer, 204)
	check("/rtc", query, renderer, 403)
	check("/rtc", query+"&"+query, "", 403)
	check("/rtc", "access_token=invalid", "", 403)
	check("/rtc", "", "", 403)
	host, err := bridge.SessionToken("current", "host", "host", "current-session")
	if err != nil {
		t.Fatal(err)
	}
	check("/rtc", "", host, 204)
	active = false
	check("/rtc", "", host, 403)
	check("/rtc", query+"&reconnect=1", "", 403)
	check("/rtc/validate", "", ticket, 403)
	check("/rtc", "", renderer, 204)
}
