package telegram

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/shanth1/podcaster/station/internal/notify"
)

func TestTelegramUpdate(t *testing.T) {
	calls := make(chan string, 3)
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Chat    string `json:"chat_id"`
			Message int64  `json:"message_id"`
		}
		if json.NewDecoder(r.Body).Decode(&body) != nil || body.Chat != "@station" || (r.URL.Path == "/editMessageText" && body.Message != 42) {
			t.Error("bad destination or message")
		}
		calls <- r.URL.Path
		w.Write([]byte(`{"ok":true,"result":{"message_id":42}}`))
	}))
	defer mock.Close()
	tg := telegram{url: mock.URL + "/", chat: "@station", client: mock.Client()}
	for _, e := range []notify.Event{{Kind: "live", Run: "one"}, {Kind: "end", Run: "two"}, {Kind: "end", Run: "one"}} {
		e.Audience = notify.Viewers
		if err := tg.Send(t.Context(), e); err != nil && !(e.Run == "two" && err == notify.ErrSkipped) {
			t.Fatal(err)
		}
	}
	if len(calls) != 2 || <-calls != "/sendMessage" || <-calls != "/editMessageText" {
		t.Fatal("unexpected announcement sequence")
	}
}

func TestTelegramDestinations(t *testing.T) {
	routes, link, err := Routes("123:dummy", "456", "@station")
	if err != nil || len(routes) != 2 || link != "https://t.me/station" {
		t.Fatal("missing route")
	}
	if _, _, err := Routes("123:dummy", "-100123", "@station"); err == nil {
		t.Fatal("accepted public admin destination")
	}
	if routes, _, err := Routes("", "", ""); err != nil || len(routes) != 0 {
		t.Fatal("disabled Telegram configured a route")
	}
}
