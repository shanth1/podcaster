package program

import (
	"slices"
	"testing"
	"time"

	"github.com/shanth1/podcaster/station/internal/video"
	"github.com/shanth1/podcaster/station/internal/wire"
)

func TestSourceOwnershipAndOrder(t *testing.T) {
	b := New("", "", t.TempDir(), func() (string, error) { return "token", nil })
	b.EnsureParticipant("guest-a")
	b.EnsureParticipant("guest-z")
	host, a, z := video.Camera("host"), video.Camera("guest-a"), video.Camera("guest-z")
	share := video.Screen("guest-a")
	publications := []video.Source{a, share, host, a, video.Camera("guest-fake")}
	b.SyncSources(video.Publications{Slots: publications})
	m, _, _ := b.Snapshot()
	if m.Scene != "auto" || !slices.Equal(m.Sources, []video.Source{host, a, share}) {
		t.Fatal(m)
	}
	for _, order := range [][]video.Source{{a, host}, {host, a, a}, {host, a, z}, {host, a, video.Screen("host")}} {
		m.Sources = order
		if b.Configure(m) {
			t.Fatal("accepted invalid permutation", order)
		}
	}
	m.Sources = []video.Source{share, host, a}
	m.Effect = "mono"
	if !b.Configure(m) || b.Configure(m) {
		t.Fatal("revision check failed")
	}
	m.Sources[0] = host
	b.SyncSources(video.Publications{Slots: publications})
	after, _, _ := b.Snapshot()
	if after.Sources[0] != share || after.Revision != m.Revision+1 {
		t.Fatal(after)
	}
	b.SyncSources(video.Publications{Slots: append(publications, z)})
	after, _, _ = b.Snapshot()
	if !slices.Equal(after.Sources, []video.Source{share, host, a, z}) {
		t.Fatal(after)
	}
	b.current = &session{id: "test", lease: "lease"}
	job, _ := b.Poll(t.Context(), &wire.Worker{Protocol: wire.Protocol, Id: "cpu"})
	if len(job.Sources) != 4 || job.Sources[0].Kind != "screen" || job.Sources[0].Owner != "guest-a" || len(job.Levels) != 3 || job.Effect != "mono" {
		t.Fatal(job)
	}
	b.RemoveParticipant("guest-a")
	b.SyncSources(video.Publications{Slots: append(publications, z)})
	after, _, _ = b.Snapshot()
	if !slices.Equal(after.Sources, []video.Source{host, z}) {
		t.Fatal("kicked guest returned", after)
	}
	b.SyncSources(video.Publications{Slots: []video.Source{host}})
	after, _, _ = b.Snapshot()
	if len(after.Sources) != 1 || after.Levels["guest-z"] != 100 {
		t.Fatal("leave revoked membership or kept slot", after)
	}
}

func TestWorkerSelection(t *testing.T) {
	for mode, want := range map[string]string{"auto": "mac", "gpu": "mac", "cpu": "mac", "server": "vps"} {
		t.Run(mode, func(t *testing.T) {
			b := New("", "", t.TempDir(), func() (string, error) { return "token", nil })
			now := time.Now()
			b.now = func() time.Time { return now }
			mac := &wire.Worker{Id: "mac", Protocol: wire.Protocol, Gpu: true}
			vps := &wire.Worker{Id: "vps", Protocol: wire.Protocol, Server: true}
			m, _, _ := b.Snapshot()
			m.Engine = mode
			if !b.Configure(m) {
				t.Fatal(mode)
			}
			b.Poll(t.Context(), &wire.Worker{Id: "old", Protocol: 2})
			if b.RendererStatus() != "unknown" {
				t.Fatal("incompatible worker")
			}
			b.Poll(t.Context(), mac)
			if mode == "server" && b.RendererStatus() == "healthy" {
				t.Fatal("external CPU accepted as server")
			}
			b.Poll(t.Context(), vps)
			b.current = &session{id: "run"}
			first, second := vps, mac
			if want == "vps" {
				first, second = mac, vps
			}
			if job, _ := b.Poll(t.Context(), first); job.Id != "" {
				t.Fatal("wrong worker", job)
			}
			job, _ := b.Poll(t.Context(), second)
			if job.Id != "run" || job.Engine != mode {
				t.Fatal(job)
			}
			m, _, _ = b.Snapshot()
			if m.Engine == "gpu" {
				m.Engine = "cpu"
			} else {
				m.Engine = "gpu"
			}
			if b.Configure(m) {
				t.Fatal("engine changed mid-lease")
			}
			now = now.Add(3 * time.Second)
			if job, _ := b.Poll(t.Context(), first); job.Id != "" || b.RendererStatus() == "healthy" {
				t.Fatal("lost worker hidden by idle worker")
			}
		})
	}
}

func TestServerWithoutExternalWorker(t *testing.T) {
	b := New("", "", t.TempDir(), func() (string, error) { return "token", nil })
	now := time.Now()
	b.now = func() time.Time { return now }
	b.Poll(t.Context(), &wire.Worker{Protocol: wire.Protocol, Id: "mac", Gpu: true})
	now = now.Add(3 * time.Second)
	server := &wire.Worker{Protocol: wire.Protocol, Id: "vps", Server: true}
	b.Poll(t.Context(), server)
	if _, got := b.Renderers(); got != (Engines{Server: true}) {
		t.Fatal(got)
	}
	for _, mode := range []string{"gpu", "cpu", "auto", "server"} {
		m, _, _ := b.Snapshot()
		m.Engine = mode
		if !b.Configure(m) {
			t.Fatal("preference blocked", mode)
		}
		if (b.RendererStatus() == "healthy") != (mode == "auto" || mode == "server") {
			t.Fatal(mode)
		}
	}
	b.current = &session{id: "run"}
	if j, _ := b.Poll(t.Context(), server); j.Id != "run" || j.Engine != "server" {
		t.Fatal(j)
	}
}

func TestAutoTarget(t *testing.T) {
	for e, want := range map[Engines]string{
		{GPU: true, CPU: true, Server: true}: "gpu",
		{CPU: true, Server: true}:            "server",
		{CPU: true}:                          "cpu",
	} {
		if target := e.target("auto", false); target != want {
			t.Fatal(e, target)
		}
		if target := e.target("auto", true); target != "gpu" {
			t.Fatal("GPU-only scene routed to", target)
		}
	}
}

func TestScreenChannelFollowsItsPublication(t *testing.T) {
	b := New("", "", "", func() (string, error) { return "token", nil })
	const id = "guest-a"
	b.EnsureParticipant(id)
	obs := video.Publications{Slots: []video.Source{video.Camera(id)}, ScreenAudio: []string{id, "host", "guest-fake"}}
	b.SyncSources(obs)
	before, _, _ := b.Snapshot()
	if len(before.ScreenLevels) != 0 {
		t.Fatal("orphan screen audio")
	}
	obs.Slots = append(obs.Slots, video.Screen(id))
	b.SyncSources(obs)
	m, _, _ := b.Snapshot()
	if len(m.ScreenLevels) != 1 || m.ScreenLevels[id] != 100 || b.Configure(before) {
		t.Fatal(m)
	}
	for _, bad := range []map[string]int32{nil, {"host": 10}, {id: -1}, {id: 201}} {
		invalid := m
		invalid.ScreenLevels = bad
		if b.Configure(invalid) {
			t.Fatal("invalid screen level", bad)
		}
	}
	m.ScreenLevels[id] = 0
	if !b.Configure(m) {
		t.Fatal("screen mute rejected")
	}
	m.ScreenLevels[id] = 123
	b.SyncSources(obs)
	after, _, _ := b.Snapshot()
	if after.ScreenLevels[id] != 0 || after.Levels[id] != 100 || after.Revision != m.Revision+1 {
		t.Fatal(after)
	}
	b.current = &session{id: "test"}
	job, _ := b.Poll(t.Context(), &wire.Worker{Protocol: wire.Protocol, Id: "worker"})
	if job.Levels[0].ScreenGain != nil || job.Levels[1].ScreenGain == nil || *job.Levels[1].ScreenGain != 0 {
		t.Fatal(job)
	}
	obs.ScreenAudio = nil
	b.SyncSources(obs)
	silent, _, _ := b.Snapshot()
	if len(silent.ScreenLevels) != 0 || len(silent.Sources) != 2 || b.Configure(after) {
		t.Fatal(silent)
	}
	obs.ScreenAudio = []string{id}
	b.SyncSources(obs)
	b.RemoveParticipant(id)
	b.SyncSources(obs)
	removed, _, _ := b.Snapshot()
	if len(removed.ScreenLevels) != 0 || len(removed.Sources) != 0 {
		t.Fatal(removed)
	}
}
