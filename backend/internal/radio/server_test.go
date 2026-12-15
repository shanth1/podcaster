package radio

import (
	"net/http/httptest"
	"testing"
	"testing/fstest"
)

func TestReceiverOnly(t *testing.T) {
	web := fstest.MapFS{
		"index.html":    {Data: []byte("Radio")},
		"assets/app.js": {Data: []byte("demo")},
		"site.json":     {Data: []byte("private")},
	}
	h, err := New(web)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		method, path string
		status       int
		body         string
	}{
		{"GET", "/", 200, "Radio"},
		{"GET", "/assets/app.js", 200, "demo"},
		{"GET", "/healthz", 204, ""},
		{"GET", "/assets/", 404, ""},
		{"GET", "/site.json", 404, ""},
		{"GET", "/studio", 404, ""},
		{"GET", "/api/config", 404, ""},
		{"POST", "/api/guest", 404, ""},
		{"POST", "/api/studio/start", 404, ""},
	} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(tc.method, tc.path, nil))
		if w.Code != tc.status || (tc.status < 400 && w.Body.String() != tc.body) {
			t.Errorf("%s %s: %d %q", tc.method, tc.path, w.Code, w.Body.String())
		}
	}
}

func TestMissingBuild(t *testing.T) {
	if _, err := New(fstest.MapFS{}); err == nil {
		t.Fatal("missing index.html accepted")
	}
}
