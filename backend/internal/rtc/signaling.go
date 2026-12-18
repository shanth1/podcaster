package rtc

import (
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"

	"github.com/livekit/protocol/auth"
)

// Signaling rechecks every join and reconnect. A previously signed guest
// ticket can outlive its membership, even after RemoveParticipant succeeds.
func (b *Bridge) Signaling(app http.Handler, upstream *url.URL, active func(string, string, string) bool) http.Handler {
	proxy := &httputil.ReverseProxy{Rewrite: func(req *httputil.ProxyRequest) {
		req.SetURL(upstream)
		req.Out.Header.Del("Cookie")
	}}
	check := func(w http.ResponseWriter, r *http.Request) {
		if !b.acceptTicket(r, active) {
			http.Error(w, "access denied", http.StatusForbidden)
			return
		}
		proxy.ServeHTTP(w, r)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /rtc", check)
	mux.HandleFunc("GET /rtc/", check)
	mux.Handle("/", app)
	return mux
}

func (b *Bridge) acceptTicket(r *http.Request, active func(string, string, string) bool) bool {
	query, err := url.ParseQuery(r.URL.RawQuery)
	values, headers := query["access_token"], r.Header.Values("Authorization")
	if err != nil || len(values)+len(headers) != 1 {
		return false
	}
	raw := query.Get("access_token")
	if len(headers) == 1 {
		var ok bool
		raw, ok = strings.CutPrefix(headers[0], "Bearer ")
		if !ok {
			return false
		}
	}
	verifier, err := auth.ParseAPIToken(raw)
	if err != nil || verifier.APIKey() != b.key {
		return false
	}
	_, grant, err := verifier.Verify(b.secret)
	if err != nil || grant.Video == nil || !grant.Video.RoomJoin {
		return false
	}
	call, ok := strings.CutPrefix(grant.Video.Room, "call-")
	return ok && call != "" && active(call, grant.Identity, grant.Metadata)
}
