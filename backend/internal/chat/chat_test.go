package chat

import "testing"

func TestBoundedHistory(t *testing.T) {
	c := &channel{changed: make(chan struct{})}
	_, changed := c.snapshot()
	for range historyLimit + 2 {
		c.post("hello", "viewer")
	}
	select {
	case <-changed:
	default:
		t.Fatal("no notification")
	}
	list, _ := c.snapshot()
	items := list.([]Message)
	if len(items) != historyLimit || items[0].ID != 3 {
		t.Fatal(items)
	}
}
