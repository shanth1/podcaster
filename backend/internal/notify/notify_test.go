package notify

import (
	"context"
	"sync/atomic"
	"testing"
	"time"
)

type fake func(context.Context, Event) error

func (fake) Name() string                              { return "test" }
func (f fake) Send(ctx context.Context, e Event) error { return f(ctx, e) }

func TestIndependentRoutesExpiryAndDuplicates(t *testing.T) {
	var attempts atomic.Int32
	delivered := make(chan string, 4)
	h := New(Route{Audience: Admin, Adapter: fake(func(ctx context.Context, e Event) error { <-ctx.Done(); return ctx.Err() })},
		Route{Audience: Admin, Adapter: fake(func(ctx context.Context, e Event) error {
			if attempts.Add(1) == 1 {
				return RetryAfter(time.Millisecond)
			}
			delivered <- e.ID
			return nil
		})}, Route{Audience: Viewers, Adapter: fake(func(context.Context, Event) error { t.Error("admin event reached public route"); return nil })})
	defer h.Close()
	for i, id := range []string{"expired", "first", "first", "second"} {
		until := time.Now().Add(time.Minute)
		if i == 0 {
			until = time.Now().Add(-time.Second)
		}
		h.Publish(Event{ID: id, Expires: until, Audience: Admin})
	}
	for _, want := range []string{"first", "second"} {
		select {
		case got := <-delivered:
			if got != want {
				t.Fatalf("got %q want %q", got, want)
			}
		case <-time.After(time.Second):
			t.Fatal("blocked by another route")
		}
	}
	if attempts.Load() != 3 {
		t.Fatal("unexpected retries")
	}
}
