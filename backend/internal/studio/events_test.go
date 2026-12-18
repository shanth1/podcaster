package studio

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/broadcast/memory"
	"github.com/shanth1/podcaster/station/internal/notify"
	"github.com/shanth1/podcaster/station/internal/room"
)

type inbox chan notify.Event

func (inbox) Name() string                                     { return "memory" }
func (i inbox) Send(ctx context.Context, e notify.Event) error { i <- e; return nil }
func TestAnnounceConfirmedPublicLiveOnly(t *testing.T) {
	i := make(inbox, 10)
	h := notify.New(notify.Route{Audience: notify.Viewers, Adapter: i})
	defer h.Close()
	s := &Server{cfg: Config{Origin: "https://station.example.org", Notifications: h}, viewers: room.NewViewers(false)}
	e := &events{Store: memory.New([]string{"room"}), server: s}
	save := func(id string, phase broadcast.Phase) { e.Save(broadcast.State{Room: "room", RunID: id, Phase: phase}) }
	save("private", broadcast.Live)
	save("private", broadcast.Ended)
	if _, err := s.viewers.SetMode("open", s.viewers.Snapshot().Revision); err != nil {
		t.Fatal(err)
	}
	save("preview", broadcast.Ready)
	save("preview", broadcast.Ended)
	for _, phase := range []broadcast.Phase{broadcast.Live, broadcast.Ended} {
		save("public", phase)
		save("public", phase)
		select {
		case event := <-i:
			if event.Run != "public" || (phase == broadcast.Live) != (event.Kind == "live") {
				t.Fatal(event.Kind, event.Run)
			}
		case <-time.After(time.Second):
			t.Fatal("missing public announcement")
		}
	}
}

func TestAnnouncementContent(t *testing.T) {
	const origin = "https://station.example.org"
	admin, viewers := make(inbox, 8), make(inbox, 8)
	h := notify.New(notify.Route{Audience: notify.Admin, Adapter: admin}, notify.Route{Audience: notify.Viewers, Adapter: viewers})
	defer h.Close()
	s := &Server{cfg: Config{Origin: origin, Notifications: h}, viewers: room.NewViewers(false)}
	e := &events{Store: memory.New([]string{"room"}), server: s}
	save := func(id string, phase broadcast.Phase) {
		st := broadcast.State{Room: "room", RunID: id, Phase: phase}
		if phase == broadcast.Failed {
			st.Failure = "encoder_failed"
		}
		e.Save(st)
	}
	read := func(i inbox, want ...string) notify.Event {
		t.Helper()
		select {
		case event := <-i:
			for _, part := range want {
				if !strings.Contains(event.Text, part) {
					t.Fatalf("missing %q in %q", part, event.Text)
				}
			}
			if i == viewers && (strings.Contains(event.Text, "/studio") || strings.Contains(event.Text, "encoder_failed")) {
				t.Fatal("internal detail in public message")
			}
			return event
		case <-time.After(time.Second):
			t.Fatal("missing announcement")
			return notify.Event{}
		}
	}
	save("closed", broadcast.Live)
	read(admin, "нужен код", origin+"/watch")
	save("closed", broadcast.Ended)
	read(admin, origin+"/studio")
	if _, err := s.viewers.SetMode("open", s.viewers.Snapshot().Revision); err != nil {
		t.Fatal(err)
	}
	for _, phase := range []broadcast.Phase{broadcast.Ended, broadcast.Failed} {
		id := string(phase)
		save(id, broadcast.Live)
		read(admin, "открыт для всех", origin+"/watch")
		live := read(viewers, "Сигналики", origin+"/watch")
		if !strings.Contains(live.EnglishText, origin+"/watch") {
			t.Fatal("no link for English subscribers")
		}
		e.started = time.Now().Add(-65 * time.Minute)
		save(id, phase)
		if phase == broadcast.Ended {
			read(admin, "1 ч 05 мин", origin+"/studio")
			read(viewers, "1 ч 05 мин", "Спасибо", origin+"/watch")
		} else {
			read(admin, "encoder_failed", origin+"/studio")
			read(viewers, "прервалась", origin+"/watch")
		}
	}
}
