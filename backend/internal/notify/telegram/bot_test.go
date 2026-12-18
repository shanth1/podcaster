package telegram

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/shanth1/podcaster/station/internal/notify"
)

type outgoing struct {
	Chat   any `json:"chat_id"`
	Text   string
	Markup json.RawMessage `json:"reply_markup"`
}

func TestBotPrivateMessages(t *testing.T) {
	dir := t.TempDir()
	messages := make(chan outgoing, 30)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var m outgoing
		if r.URL.Path != "/sendMessage" || json.NewDecoder(r.Body).Decode(&m) != nil {
			t.Error("unexpected request")
		}
		messages <- m
		fmt.Fprint(w, `{"ok":true,"result":{}}`)
	}))
	defer server.Close()
	open := func() *Bot {
		b, err := OpenBot(dir, "123:dummy", "456")
		if err != nil {
			t.Fatal(err)
		}
		b.api.url = server.URL + "/"
		return b
	}
	b := open()
	ctx := t.Context()
	handle := func(n int64, kind, text string) {
		var u update
		u.ID = n
		u.Message.Chat.ID = 123
		u.Message.Chat.Type = kind
		u.Message.From.ID = 123
		u.Message.Text = text
		if err := b.handle(ctx, u); err != nil {
			t.Fatal(err)
		}
	}
	handle(1, "group", "/on")
	handle(2, "private", "/start alerts")
	if len(messages) != 1 || !strings.Contains(string((<-messages).Markup), "Включить уведомления") || len(b.state.Subscribers) != 0 {
		t.Fatal("unexpected subscription")
	}
	handle(3, "private", "Включить уведомления")
	if !strings.Contains(string((<-messages).Markup), "Выключить уведомления") {
		t.Fatal("no opt out")
	}
	b = open()
	handle(3, "private", "/off")
	live := notify.Event{Kind: "live", Text: "live", Expires: time.Now().Add(time.Minute), Audience: notify.Viewers}
	if len(messages) != 0 || b.Send(ctx, live) != nil || (<-messages).Text != "live" {
		t.Fatal("subscription or offset lost")
	}
	live.Relevant = func() bool { return false }
	if b.Send(ctx, live) != notify.ErrSkipped {
		t.Fatal("stale live")
	}
	if b.Send(ctx, notify.Event{Kind: "live", Audience: notify.Admin}) != notify.ErrSkipped {
		t.Fatal("private event leaked")
	}
	handle(4, "private", "Написать нам")
	handle(5, "private", "привет")
	handle(6, "private", "/feedback")
	handle(7, "private", "второй текст")
	handle(8, "private", "/off")
	handle(9, "private", "/id")
	close(messages)
	delivered := 0
	var last outgoing
	for m := range messages {
		last = m
		if m.Chat == "456" {
			delivered++
			if m.Text != "✉ Сообщение зрителя\n\nпривет" {
				t.Fatal("unexpected feedback")
			}
		}
	}
	if last.Text != "ID этого чата · 123" || delivered != 1 || len(open().state.Subscribers) != 0 {
		t.Fatal("feedback or unsubscribe failed")
	}
	raw, err := os.ReadFile(b.path)
	if err != nil || strings.Contains(string(raw), "привет") || strings.Contains(string(raw), "123") {
		t.Fatal("retained text or chat")
	}
}

func TestBotPolling(t *testing.T) {
	b, err := OpenBot(t.TempDir(), "123:test", "")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	var reply outgoing
	done := make(chan struct{}, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/getMe":
			fmt.Fprint(w, `{"ok":true,"result":{"username":"demo_bot"}}`)
		case "/getUpdates":
			var q struct{ Offset int64 }
			json.NewDecoder(r.Body).Decode(&q)
			if q.Offset == 43 {
				done <- struct{}{}
				cancel()
				return
			}
			fmt.Fprint(w, `{"ok":true,"result":[{"update_id":42,"message":{"chat":{"type":"private","id":9},"from":{"id":9,"language_code":"en"},"text":"/on"}}]}`)
		case "/sendMessage":
			json.NewDecoder(r.Body).Decode(&reply)
			fmt.Fprint(w, `{"ok":true,"result":{}}`)
		default:
			t.Error("unexpected call")
		}
	}))
	b.api.url = server.URL + "/"
	b.Run(ctx)
	server.Close()
	if len(done) != 1 || b.Link() != "https://t.me/demo_bot?start=alerts" || !strings.Contains(reply.Text, "Alerts are on") || strings.Contains(string(reply.Markup), "feedback") {
		t.Fatal("bad polling or menu")
	}
}

func TestBlockedSubscriberRemoved(t *testing.T) {
	b, err := OpenBot(t.TempDir(), "456:dummy", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := b.commit(123, 1, "ru"); err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusForbidden) }))
	defer server.Close()
	b.api.url = server.URL + "/"
	err = b.Send(t.Context(), notify.Event{Kind: "live", Audience: notify.Viewers, Expires: time.Now().Add(time.Minute)})
	if err != notify.ErrSkipped || len(b.state.Subscribers) != 0 || b.state.Offset != 123 {
		t.Fatal("failed to remove blocked recipient")
	}
}
