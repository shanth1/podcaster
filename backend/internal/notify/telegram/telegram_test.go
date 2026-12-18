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
	if routes, link, err := Routes("", "", "@station"); err != nil || len(routes) != 0 || link != "https://t.me/station" {
		t.Fatal("channel-only link")
	}
	if routes, _, err := Routes("", "", ""); err != nil || len(routes) != 0 {
		t.Fatal("disabled Telegram configured a route")
	}
}

func TestAnnouncementMarkup(t *testing.T) {
	e := notify.Event{Kind: "live", Text: "В эфире\n\nНачали!", EnglishText: "We’re live!\n\nWatch → https://station.example.org/watch"}
	body := announcement(123, e, "en")
	if body["parse_mode"] != "HTML" || body["text"] != "<b>We’re live!</b>\n\nWatch → https://station.example.org/watch" {
		t.Fatal(body)
	}
	security := announcement("456", notify.Event{Kind: "security", Text: "Вход · <b>A & B</b>"}, "ru")
	if security["text"] != "<b>🔐 Доступ к Рубке</b>\n\nВход · &lt;b&gt;A &amp; B&lt;/b&gt;" {
		t.Fatal(security)
	}
	if _, ok := message("456", "feedback\n\n<b>text</b>")["parse_mode"]; ok {
		t.Fatal("feedback treated as markup")
	}
}
