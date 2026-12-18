package telegram

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"regexp"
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

func Routes(token, admin, channel string) ([]notify.Route, string, error) {
	if token == "" && admin == "" && channel == "" {
		return nil, "", nil
	}
	if !regexp.MustCompile(`^[0-9]+:[a-zA-Z0-9_-]+$`).MatchString(token) || admin == "" && channel == "" ||
		admin != "" && !regexp.MustCompile(`^[1-9][0-9]*$`).MatchString(admin) ||
		channel != "" && !regexp.MustCompile(`^@[a-zA-Z0-9_]+$`).MatchString(channel) {
		return nil, "", errors.New("check TELEGRAM_BOT_TOKEN, TELEGRAM_ADMIN_CHAT_ID and TELEGRAM_CHANNEL (@username)")
	}
	var routes []notify.Route
	var link string
	for audience, chat := range map[notify.Audience]string{notify.Admin: admin, notify.Viewers: channel} {
		if chat == "" {
			continue
		}
		if audience == notify.Viewers {
			link = "https://t.me/" + channel[1:]
		}
		routes = append(routes, notify.Route{Audience: audience, Adapter: &telegram{url: "https://api.telegram.org/bot" + token + "/", chat: chat,
			client: &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}})
	}
	return routes, link, nil
}
func (t *telegram) Name() string { return "telegram" }
func (t *telegram) Send(ctx context.Context, e notify.Event) error {
	body := map[string]any{"chat_id": t.chat, "text": e.Text, "link_preview_options": map[string]bool{"is_disabled": true}}
	method := "sendMessage"
	if e.Audience == notify.Viewers && e.Kind == "end" {
		if e.Run != t.run || t.message == 0 {
			return notify.ErrSkipped
		}
		method = "editMessageText"
		body["message_id"] = t.message
	}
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
		OK     bool
		Result struct {
			Message int64 `json:"message_id"`
		}
		Parameters struct {
			Delay int `json:"retry_after"`
		}
	}
	err = json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&reply)
	if resp.StatusCode == 429 {
		return notify.RetryAfter(time.Duration(max(1, reply.Parameters.Delay)) * time.Second)
	}
	if err != nil || resp.StatusCode != 200 || !reply.OK {
		return errors.New("telegram rejected message")
	}
	if e.Kind == "live" {
		t.message = reply.Result.Message
		t.run = e.Run
	}
	return nil
}
