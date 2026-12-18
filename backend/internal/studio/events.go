package studio

import (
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
}

func (e *events) Save(st broadcast.State) {
	e.Store.Save(st)
	s := e.server
	hub := s.cfg.Notifications
	if hub == nil {
		return
	}
	kind, text := "live", "🔴 Начался эфир"
	open := s.viewers.Snapshot().Mode == "open"
	public := false
	switch st.Phase {
	case broadcast.Live:
		if e.live == st.RunID {
			return
		}
		e.live = st.RunID
		if open {
			e.public = st.RunID
			public = true
		}
	case broadcast.Ended, broadcast.Failed:
		if e.live != st.RunID {
			return
		}
		kind, text = "end", "Эфир завершён"
		public = e.public == st.RunID
		e.live, e.public = "", ""
	default:
		return
	}
	event := notify.Event{ID: kind + "." + st.RunID, Kind: kind, Run: st.RunID, Text: text, Audience: notify.Admin, Expires: time.Now().Add(5 * time.Minute)}
	if st.Phase == broadcast.Failed {
		event.Text = "Эфир прерван · " + st.Failure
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
		event.Text = text + "\n" + s.cfg.Origin + "/watch"
		if kind == "live" {
			live := event.Relevant
			event.Relevant = func() bool { return live() && s.viewers.Snapshot().Mode == "open" }
		}
		hub.Publish(event)
	}
}

func (s *Server) Idle() bool {
	st, _, _ := s.runs.Snapshot(s.cfg.Room)
	return st.Phase == broadcast.Idle || st.Phase == broadcast.Failed || st.Phase == broadcast.Ended
}
