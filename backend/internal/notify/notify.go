// Package notify routes station events to independent, outbound-only adapters.
package notify

import (
	"context"
	"errors"
	"log"
	"sync"
	"time"
)

type Audience string

const (
	Admin   Audience = "admin"
	Viewers Audience = "viewers"
)

type Event struct {
	ID, Kind, Run, Text string
	EnglishText         string // Optional translation for English-speaking recipients.
	Audience            Audience
	Expires             time.Time
	// A queued announcement can cease to be public before delivery.
	Relevant func() bool
}
type Adapter interface {
	Name() string
	Send(context.Context, Event) error
}
type Route struct {
	Audience Audience
	Adapter  Adapter
	Timeout  time.Duration // Defaults to six seconds for a single delivery.
}
type Status struct {
	Adapter               string
	Audience              Audience
	Last                  string
	At                    time.Time
	Sent, Failed, Skipped int
}
type worker struct {
	Route
	queue  chan Event
	mu     sync.Mutex
	status Status
}
type Hub struct {
	workers []*worker
	cancel  context.CancelFunc
	wg      sync.WaitGroup
}

func New(routes ...Route) *Hub {
	ctx, cancel := context.WithCancel(context.Background())
	h := &Hub{cancel: cancel}
	for _, route := range routes {
		w := &worker{Route: route, queue: make(chan Event, 128), status: Status{Adapter: route.Adapter.Name(), Audience: route.Audience}}
		h.workers = append(h.workers, w)
		h.wg.Go(func() { w.run(ctx) })
	}
	return h
}
func (h *Hub) Close() { h.cancel(); h.wg.Wait() }
func (h *Hub) Status() []Status {
	out := []Status{}
	for _, w := range h.workers {
		w.mu.Lock()
		out = append(out, w.status)
		w.mu.Unlock()
	}
	return out
}
func (h *Hub) Alert(text string) {
	h.Publish(Event{Kind: "security", Text: text, Audience: Admin, Expires: time.Now().Add(time.Hour)})
}
func (h *Hub) Publish(e Event) {
	if h == nil {
		return
	}
	for _, w := range h.workers {
		if w.Audience != e.Audience {
			continue
		}
		select {
		case w.queue <- e:
		default:
			w.record("overflow")
		}
	}
}
func (w *worker) record(result string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.status.Last = result
	w.status.At = time.Now()
	switch result {
	case "sent":
		w.status.Sent++
	case "skipped":
		w.status.Skipped++
	default:
		w.status.Failed++
	}
}

var ErrSkipped = errors.New("notification no longer applicable")

type RetryAfter time.Duration

func (RetryAfter) Error() string { return "temporary delivery failure" }
func (w *worker) run(ctx context.Context) {
	seen := map[string]time.Time{}
	for {
		select {
		case <-ctx.Done():
			return
		case e := <-w.queue:
			for id, until := range seen {
				if !time.Now().Before(until) {
					delete(seen, id)
				}
			}
			if e.ID != "" {
				if _, ok := seen[e.ID]; ok {
					w.record("skipped")
					continue
				}
				seen[e.ID] = e.Expires
			}
			w.record(w.deliver(ctx, e))
		}
	}
}
func (w *worker) deliver(ctx context.Context, e Event) string {
	for attempt := 1; attempt <= 3; attempt++ {
		if !time.Now().Before(e.Expires) || e.Relevant != nil && !e.Relevant() {
			return "skipped"
		}
		timeout := w.Timeout
		if timeout <= 0 {
			timeout = 6 * time.Second
		}
		c, cancel := context.WithTimeout(ctx, min(timeout, time.Until(e.Expires)))
		err := w.Adapter.Send(c, e)
		cancel()
		if err == nil {
			return "sent"
		}
		if errors.Is(err, ErrSkipped) {
			return "skipped"
		}
		var delay RetryAfter
		if attempt == 3 || !errors.As(err, &delay) {
			break
		}
		select {
		case <-ctx.Done():
			return "skipped"
		case <-time.After(min(time.Until(e.Expires), time.Duration(delay))):
		}
	}
	// No raw transport errors: URLs can contain API tokens.
	log.Printf("notification failed: %s %s %s", w.Adapter.Name(), e.Audience, e.Kind)
	return "failed"
}
