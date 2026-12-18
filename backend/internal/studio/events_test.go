package studio

import (
	"context"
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
