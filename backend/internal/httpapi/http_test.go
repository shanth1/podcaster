package httpapi

import (
	"net/http/httptest"
	"testing"
)

func TestNestedStreamChecks(t *testing.T) {
	r := httptest.NewRequest("GET", "/events", nil)
	r = WithStreamCheck(r, func() bool { return true })
	r = WithStreamCheck(r, func() bool { return false })
	w := httptest.NewRecorder()
	Stream(w, r, func() (any, <-chan struct{}) {
		return []string{}, make(chan struct{})
	})
	if w.Body.Len() != 0 {
		t.Fatal("inactive stream wrote data")
	}
}
