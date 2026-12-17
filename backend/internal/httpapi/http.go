package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

func JSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func Error(w http.ResponseWriter, status int, code string) {
	JSON(w, status, map[string]string{"error": code})
}

func Decode(w http.ResponseWriter, r *http.Request, out any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	dec.DisallowUnknownFields()
	if dec.Decode(out) != nil || dec.Decode(new(any)) != io.EOF {
		Error(w, 400, "invalid_json")
		return false
	}
	return true
}

type streamCheck struct{}

// WithStreamCheck revalidates long-running subscriptions after access changes.
func WithStreamCheck(r *http.Request, check func() bool) *http.Request {
	previous, _ := r.Context().Value(streamCheck{}).(func() bool)
	if previous != nil {
		next := check
		check = func() bool { return previous() && next() }
	}
	return r.WithContext(context.WithValue(r.Context(), streamCheck{}, check))
}

// Stream sends the latest snapshot on connect, reconnect and invalidation.
func Stream(w http.ResponseWriter, r *http.Request, snapshot func() (any, <-chan struct{})) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	ctrl := http.NewResponseController(w)
	tick := time.NewTicker(15 * time.Second)
	defer tick.Stop()
	check, _ := r.Context().Value(streamCheck{}).(func() bool)
	for {
		state, changed := snapshot()
		if check != nil && !check() {
			return
		}
		data, err := json.Marshal(state)
		if err != nil {
			return
		}
		ctrl.SetWriteDeadline(time.Now().Add(5 * time.Second))
		if _, err := fmt.Fprintf(w, "data: %s\n\n", data); err != nil || ctrl.Flush() != nil {
			return
		}
		select {
		case <-r.Context().Done():
			return
		case <-changed:
		case <-tick.C:
		}
	}
}
