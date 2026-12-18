package studio

import (
	"fmt"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/notify"
)

// Save is serialized by broadcast.Service. Observe committed transitions,
// including short runs that would be missed by polling the current phase.
type events struct {
	broadcast.Store
	server       *Server
	live, public string
	started      time.Time
}

func (e *events) Save(st broadcast.State) {
	e.Store.Save(st)
	s := e.server
	hub := s.cfg.Notifications
	if hub == nil {
		return
	}
	now := time.Now()
	kind := "live"
	open := s.viewers.Snapshot().Mode == "open"
	public := false
	switch st.Phase {
	case broadcast.Live:
		if e.live == st.RunID {
			return
		}
		e.live = st.RunID
		e.started = now
		if open {
			e.public = st.RunID
			public = true
		}
	case broadcast.Ended, broadcast.Failed:
		if e.live != st.RunID {
			return
		}
		kind = "end"
		public = e.public == st.RunID
		e.live, e.public = "", ""
	default:
		return
	}
	event := notify.Event{ID: kind + "." + st.RunID, Kind: kind, Run: st.RunID, Audience: notify.Admin, Expires: now.Add(5 * time.Minute)}
	watch := s.cfg.Origin + "/watch"
	studio := s.cfg.Origin + "/studio"
	var viewerText, viewerEnglish string
	duration := airtime(now.Sub(e.started))
	switch st.Phase {
	case broadcast.Live:
		access := "Для просмотра нужен код."
		if open {
			access = "Эфир открыт для всех."
		}
		event.Text = "🔴 Сигналики в эфире\n\n" + access + "\n\nСмотреть эфир → " + watch
		viewerText = "🔴 Сигналики в эфире!\n\nПрисоединяйтесь, мы уже начали. Регистрация не нужна.\n\nСмотреть эфир → " + watch
		viewerEnglish = "🔴 Signaliki is live!\n\nJoin us now. No sign-up needed.\n\nWatch live → " + watch
	case broadcast.Ended:
		event.Text = "🏁 Эфир завершён\n\nВремя в эфире · " + duration + "\n\nОткрыть Рубку → " + studio
		viewerText = "🌙 До встречи в следующем эфире!\n\nСпасибо, что были с нами! Время в эфире · " + duration + "\n\nСледующий эфир смотрите здесь → " + watch
	case broadcast.Failed:
		event.Text = "⚠️ Эфир прервался\n\nВремя в эфире · " + duration + "\nКод ошибки · " + st.Failure + "\n\nПроверить Рубку → " + studio
		viewerText = "📡 Трансляция прервалась\n\nСпасибо, что были с нами. Проверить, вернулись ли мы в эфир, можно здесь → " + watch
	}
	if kind == "live" {
		event.Relevant = func() bool {
			now, _, _ := e.Snapshot(st.Room)
			return now.RunID == st.RunID && now.Phase == broadcast.Live
		}
	}
	hub.Publish(event)
	if public {
		event.Audience = notify.Viewers
		event.Text, event.EnglishText = viewerText, viewerEnglish
		if kind == "live" {
			live := event.Relevant
			event.Relevant = func() bool { return live() && s.viewers.Snapshot().Mode == "open" }
		}
		hub.Publish(event)
	}
}

func airtime(d time.Duration) string {
	if d < time.Second {
		return "меньше секунды"
	}
	h, m, s := int(d/time.Hour), int(d/time.Minute)%60, int(d/time.Second)%60
	if h > 0 {
		return fmt.Sprintf("%d ч %02d мин %02d с", h, m, s)
	}
	if m > 0 {
		return fmt.Sprintf("%d мин %02d с", m, s)
	}
	return fmt.Sprintf("%d с", s)
}

func (s *Server) Idle() bool {
	st, _, _ := s.runs.Snapshot(s.cfg.Room)
	return st.Phase == broadcast.Idle || st.Phase == broadcast.Failed || st.Phase == broadcast.Ended
}
