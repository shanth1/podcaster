package telegram

import (
	"context"
	"log"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

func (b *Bot) handle(ctx context.Context, u update) error {
	m := u.Message
	id := m.Chat.ID
	b.mu.Lock()
	seen := u.ID < b.state.Offset
	_, on := b.state.Subscribers[id]
	b.mu.Unlock()
	if seen {
		return nil
	}
	if m.Chat.Type != "private" || id <= 0 || m.From.ID != id || m.From.Bot || m.Text == "" {
		return b.commit(u.ID+1, 0, "")
	}
	lang := "en"
	if strings.HasPrefix(m.From.Language, "ru") || m.From.Language == "" {
		lang = "ru"
	}
	t := func(ru, en string) string {
		if lang == "ru" {
			return ru
		}
		return en
	}
	enable := t("Включить уведомления", "Turn alerts on")
	disable := t("Выключить уведомления", "Turn alerts off")
	feedback := t("Написать нам", "Send feedback")
	cancel := t("Отмена", "Cancel")
	text := strings.TrimSpace(m.Text)
	now := time.Now()
	for chat, d := range b.dialogs {
		if now.After(d.waiting) && now.After(d.cooldown) {
			delete(b.dialogs, chat)
		}
	}
	d := b.dialogs[id]
	waiting := now.Before(d.waiting)
	d.waiting = time.Time{}
	var change int64
	var subscription, reply string
	forward := false
	switch {
	case text == "/id":
		reply = t("ID этого чата · ", "This chat ID · ") + strconv.FormatInt(id, 10)
	case text == "/on" || text == enable:
		on, change, subscription = true, id, lang
	case text == "/off" || text == disable:
		on, change = false, id
	case text == cancel || text == "/cancel" || text == "/start" || strings.HasPrefix(text, "/start "):
	case b.admin != "" && (text == feedback || text == "/feedback"):
		if now.Before(d.cooldown) {
			reply = t("Попробуйте через минуту.", "Please try again in a minute.")
		} else {
			d.waiting = now.Add(10 * time.Minute)
			reply = t("Отправьте одно сообщение до 1500 знаков в течение 10 минут. Владелец получит только текст.", "Send one message of up to 1,500 characters within 10 minutes. The owner will receive only your text.")
		}
	case b.admin != "" && waiting && !strings.HasPrefix(text, "/"):
		if text == "" || utf8.RuneCountInString(text) > 1500 {
			d.waiting = now.Add(10 * time.Minute)
			reply = t("Нужно от 1 до 1500 знаков.", "Please use 1 to 1,500 characters.")
		} else {
			forward = true
		}
	}
	if err := b.commit(u.ID+1, change, subscription); err != nil {
		return err
	}
	if forward {
		if err := b.send(ctx, b.admin, "✉ Сообщение зрителя\n\n"+text, nil); err != nil {
			reply = t("Не удалось отправить. Попробуйте позже.", "Delivery failed. Please try again later.")
		} else {
			d.cooldown = now.Add(time.Minute)
			reply = t("Сообщение отправлено. Спасибо!", "Message sent. Thank you!")
		}
	}
	if !d.waiting.IsZero() || !d.cooldown.IsZero() {
		b.dialogs[id] = d
	} else {
		delete(b.dialogs, id)
	}
	buttons := []string{enable}
	if on {
		buttons[0] = disable
	}
	if b.admin != "" {
		buttons = append(buttons, feedback)
	}
	if !d.waiting.IsZero() {
		buttons = []string{cancel}
	}
	if reply == "" {
		reply = t("Уведомления о начале открытых эфиров выключены.", "Alerts for public streams are off.")
		if on {
			reply = t("Уведомления включены. Напишем, когда начнётся открытый эфир.", "Alerts are on. We’ll let you know when a public stream starts.")
		}
	}
	if err := b.send(ctx, id, reply, buttons); err != nil {
		log.Print("Telegram bot could not deliver a reply")
	}
	return nil
}
