package telegram

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/shanth1/podcaster/station/internal/notify"
)

// The bot only accepts private messages. It has no Studio dependency.
type Bot struct {
	api         *telegram
	admin, path string
	mu          sync.Mutex
	link        atomic.Pointer[string]
	state       botState
	// Only the polling goroutine handles conversations.
	dialogs map[int64]dialog
}

type botState struct {
	Offset      int64
	Subscribers map[int64]string // private chat ID to language
}
type dialog struct{ waiting, cooldown time.Time }

type update struct {
	ID      int64 `json:"update_id"`
	Message struct {
		Chat struct {
			ID   int64
			Type string
		}
		From struct {
			ID       int64
			Bot      bool   `json:"is_bot"`
			Language string `json:"language_code"`
		}
		Text string
	}
}

func OpenBot(dir, token, admin string) (*Bot, error) {
	if !validToken.MatchString(token) || admin != "" && !privateChat.MatchString(admin) {
		return nil, errors.New("invalid Telegram bot configuration")
	}
	id, _, _ := strings.Cut(token, ":")
	b := &Bot{api: transport(token), admin: admin, path: filepath.Join(dir, "telegram-"+id+".json"), dialogs: map[int64]dialog{}}
	data, err := os.ReadFile(b.path)
	if err == nil {
		if json.Unmarshal(data, &b.state) != nil || b.state.Subscribers == nil {
			return nil, errors.New("invalid Telegram subscription file")
		}
	} else if errors.Is(err, os.ErrNotExist) {
		b.state.Subscribers = map[int64]string{}
	} else {
		return nil, errors.New("cannot read Telegram subscriptions")
	}
	return b, nil
}

// Commit the offset and subscription change before acknowledging the update.
func (b *Bot) commit(offset, id int64, language string) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	state := b.state
	if offset > 0 {
		state.Offset = offset
	}
	if id != 0 {
		state.Subscribers = maps.Clone(state.Subscribers)
		if language == "" {
			delete(state.Subscribers, id)
		} else {
			state.Subscribers[id] = language
		}
	}
	f, err := os.CreateTemp(filepath.Dir(b.path), ".telegram-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(state)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if err = os.Rename(f.Name(), b.path); err != nil {
		return err
	}
	b.state = state
	return nil
}

func (b *Bot) Link() string {
	if link := b.link.Load(); link != nil {
		return *link
	}
	return ""
}

func (b *Bot) Run(ctx context.Context) {
	var me struct{ Username string }
	valid := regexp.MustCompile(`^[A-Za-z0-9_]{5,32}$`)
	for ctx.Err() == nil {
		poll, cancel := context.WithTimeout(ctx, 25*time.Second)
		var err error
		if b.Link() == "" {
			err = b.api.call(poll, "getMe", struct{}{}, &me)
			if err == nil && !valid.MatchString(me.Username) {
				err = errors.New("cannot identify bot")
			}
		}
		var updates []update
		if err == nil {
			b.mu.Lock()
			offset := b.state.Offset
			b.mu.Unlock()
			timeout := 15
			if b.Link() == "" {
				timeout = 0
			} // Verify getUpdates before exposing a link.
			err = b.api.call(poll, "getUpdates", map[string]any{"offset": offset, "timeout": timeout, "limit": 10, "allowed_updates": []string{"message"}}, &updates)
		}
		cancel()
		if err == nil {
			if b.Link() == "" {
				link := "https://t.me/" + me.Username + "?start=alerts"
				b.link.Store(&link)
			}
			for _, u := range updates {
				if ctx.Err() != nil {
					return
				}
				if err = b.handle(ctx, u); err != nil {
					break
				}
			}
		}
		if err != nil && ctx.Err() == nil {
			b.link.Store(nil)
			log.Print("Telegram polling unavailable, check bot token, webhook, other pollers and state directory")
			var delay notify.RetryAfter
			errors.As(err, &delay)
			select {
			case <-ctx.Done():
				return
			case <-time.After(max(15*time.Second, time.Duration(delay))):
			}
		}
	}
}

func (b *Bot) send(ctx context.Context, chat any, text string, buttons []string) error {
	body := message(chat, text)
	if len(buttons) > 0 {
		keyboard := [][]map[string]string{}
		for _, label := range buttons {
			keyboard = append(keyboard, []map[string]string{{"text": label}})
		}
		body["reply_markup"] = map[string]any{"keyboard": keyboard, "resize_keyboard": true}
	}
	return b.sendMessage(ctx, body)
}

func (b *Bot) sendMessage(ctx context.Context, body map[string]any) error {
	c, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	return b.api.call(c, "sendMessage", body, nil)
}

func (b *Bot) Name() string { return "telegram-bot" }
func (b *Bot) Send(ctx context.Context, e notify.Event) error {
	if e.Audience != notify.Viewers || e.Kind != "live" {
		return notify.ErrSkipped
	}
	b.mu.Lock()
	subscribers := maps.Clone(b.state.Subscribers)
	b.mu.Unlock()
	sent := false
	var failure error
	for id, lang := range subscribers {
		body := announcement(id, e, lang)
		delay := 50 * time.Millisecond
		for attempt := 0; attempt < 3; attempt++ {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(delay):
			}
			if !time.Now().Before(e.Expires) || e.Relevant != nil && !e.Relevant() {
				return notify.ErrSkipped
			}
			b.mu.Lock()
			_, ok := b.state.Subscribers[id]
			b.mu.Unlock()
			if !ok {
				break
			}
			err := b.sendMessage(ctx, body)
			if err == nil {
				sent = true
				break
			}
			if errors.Is(err, errBlocked) {
				if err := b.commit(0, id, ""); err != nil {
					failure = err
				}
				break
			}
			var retry notify.RetryAfter
			if errors.As(err, &retry) && attempt < 2 {
				delay = time.Duration(retry)
				continue
			}
			// Never retry the entire audience after a partial delivery.
			failure = errors.New("subscriber delivery failed")
			break
		}
	}
	if failure != nil {
		return failure
	}
	if !sent {
		return notify.ErrSkipped
	}
	return nil
}
