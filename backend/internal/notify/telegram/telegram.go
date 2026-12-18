package telegram

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"html"
	"io"
	"net"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/shanth1/podcaster/station/internal/notify"
)

type telegram struct {
	url, chat string
	client    *http.Client
	// Only the last announced run may be edited. Each route is serial.
	run     string
	message int64
}

var validToken = regexp.MustCompile(`^[0-9]+:[a-zA-Z0-9_-]+$`)
var privateChat = regexp.MustCompile(`^[1-9][0-9]*$`)
var errBlocked = errors.New("bot blocked")

func transport(token string) *telegram {
	return &telegram{url: "https://api.telegram.org/bot" + token + "/", client: &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

func Routes(token, admin, channel string) ([]notify.Route, string, error) {
	var link string
	if channel != "" {
		if !regexp.MustCompile(`^@[a-zA-Z0-9_]{5,32}$`).MatchString(channel) {
			return nil, "", errors.New("check TELEGRAM_CHANNEL (@username)")
		}
		link = "https://t.me/" + channel[1:]
	}
	if token == "" && admin == "" {
		return nil, link, nil
	}
	if !validToken.MatchString(token) || admin != "" && !privateChat.MatchString(admin) {
		return nil, link, errors.New("check TELEGRAM_BOT_TOKEN and TELEGRAM_ADMIN_CHAT_ID")
	}
	var routes []notify.Route
	for audience, chat := range map[notify.Audience]string{notify.Admin: admin, notify.Viewers: channel} {
		if chat == "" {
			continue
		}
		t := transport(token)
		t.chat = chat
		routes = append(routes, notify.Route{Audience: audience, Adapter: t})
	}
	return routes, link, nil
}
func (t *telegram) Name() string { return "telegram" }
func message(chat any, text string) map[string]any {
	return map[string]any{"chat_id": chat, "text": text, "link_preview_options": map[string]bool{"is_disabled": true}}
}

// Keep Telegram markup out of notification events and viewer feedback.
func announcement(chat any, e notify.Event, language string) map[string]any {
	text := e.Text
	if language == "en" && e.EnglishText != "" {
		text = e.EnglishText
	}
	if e.Kind == "security" {
		text = "🔐 Доступ к Рубке\n\n" + text
	}
	body := message(chat, text)
	if heading, detail, ok := strings.Cut(text, "\n\n"); ok {
		body["parse_mode"] = "HTML"
		body["text"] = "<b>" + html.EscapeString(heading) + "</b>\n\n" + html.EscapeString(detail)
	}
	return body
}

func (t *telegram) Send(ctx context.Context, e notify.Event) error {
	body := announcement(t.chat, e, "ru")
	method := "sendMessage"
	if e.Audience == notify.Viewers && e.Kind == "end" {
		if e.Run != t.run || t.message == 0 {
			return notify.ErrSkipped
		}
		method = "editMessageText"
		body["message_id"] = t.message
	}
	var result struct {
		Message int64 `json:"message_id"`
	}
	if err := t.call(ctx, method, body, &result); err != nil {
		return err
	}
	if e.Kind == "live" {
		t.message = result.Message
		t.run = e.Run
	}
	return nil
}

func (t *telegram) call(ctx context.Context, method string, body any, result any) error {
	raw, _ := json.Marshal(body)
	req, err := http.NewRequestWithContext(ctx, "POST", t.url+method, bytes.NewReader(raw))
	if err != nil {
		return errors.New("invalid request")
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := t.client.Do(req)
	if err != nil {
		var op *net.OpError
		if errors.As(err, &op) && op.Op == "dial" {
			return notify.RetryAfter(2 * time.Second)
		}
		return errors.New("delivery uncertain")
	}
	defer resp.Body.Close()
	var reply struct {
		OK         bool
		Result     json.RawMessage
		Parameters struct {
			Delay int `json:"retry_after"`
		}
	}
	err = json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&reply)
	if resp.StatusCode == http.StatusForbidden {
		return errBlocked
	}
	if resp.StatusCode == 429 {
		return notify.RetryAfter(time.Duration(max(1, reply.Parameters.Delay)) * time.Second)
	}
	if err != nil || resp.StatusCode != 200 || !reply.OK {
		return errors.New("telegram rejected message")
	}
	if result != nil && json.Unmarshal(reply.Result, result) != nil {
		return errors.New("invalid Telegram response")
	}
	return nil
}
