package program

import (
	"context"
	"fmt"
	"maps"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/wire"
)

func TestRenderLifecycle(t *testing.T) {
	b := New("url", "key", t.TempDir(), func() (string, error) { return "ticket", nil })
	ctx := t.Context()
	for i := 0; i < 20; i++ {
		run, cancel := context.WithCancel(ctx)
		ready := make(chan struct{})
		done := make(chan error, 1)
		go func() { done <- b.Run(run, broadcast.Job{RunID: "test"}, func() { close(ready) }) }()
		var job *wire.Job
		for tries := 0; tries < 500; tries++ {
			job, _ = b.Poll(ctx, &wire.Worker{Protocol: wire.Protocol, Id: "worker"})
			if job.Id != "" {
				break
			}
			time.Sleep(time.Millisecond)
		}
		if job.Id == "" {
			t.Fatal("worker never assigned")
		}
		other, _ := b.Poll(ctx, &wire.Worker{Protocol: wire.Protocol, Id: "other"})
		if other.Id != "" {
			t.Fatal("assigned twice")
		}
		segment := make([]byte, 188)
		segment[0] = 0x47
		out := &wire.Output{Id: job.Id, Lease: job.Lease, Segment: segment, Applied: job.Revision}
		if _, err := b.Report(ctx, out); err != nil {
			t.Fatal(err)
		}
		if data, _ := b.Read(job.Id, "index.m3u8"); data != nil {
			t.Fatal("premature live")
		}
		if !b.Record(job.Id, true) {
			t.Fatal("record failed")
		}
		for _, seq := range []uint64{1, 1, 2} {
			out.Sequence = seq
			if _, err := b.Report(ctx, out); err != nil {
				t.Fatal(err)
			}
		}
		select {
		case <-ready:
		case <-time.After(time.Second):
			t.Fatal("no ready")
		}
		list, _ := b.Read(job.Id, "index.m3u8")
		if strings.Count(string(list), "EXTINF") != 3 {
			t.Fatal(string(list))
		}
		cancel()
		<-done
		if _, e := b.Report(ctx, out); e == nil {
			t.Fatal("stale output accepted")
		}
		<-b.rec.done
		info, err := os.Stat(b.File())
		if err != nil || info.Size() != 376 {
			t.Fatal("missing or duplicate recorded data")
		}
	}
}

func TestRendererHeartbeat(t *testing.T) {
	b := New("url", "key", t.TempDir(), func() (string, error) { return "ticket", nil })
	now := time.Unix(100, 0)
	b.now = func() time.Time { return now }
	if got := b.RendererStatus(); got != "unknown" {
		t.Fatal(got)
	}
	if _, err := b.Poll(t.Context(), &wire.Worker{Protocol: wire.Protocol, Id: "worker"}); err != nil {
		t.Fatal(err)
	}
	if got := b.RendererStatus(); got != "healthy" {
		t.Fatal(got)
	}
	now = now.Add(3 * time.Second)
	if got := b.RendererStatus(); got != "unavailable" {
		t.Fatal(got)
	}
	if _, err := b.Poll(t.Context(), &wire.Worker{}); err != nil {
		t.Fatal(err)
	}
	if got := b.RendererStatus(); got != "unavailable" {
		t.Fatal("empty worker refreshed heartbeat", got)
	}
}

func TestAllowEmptyAndFailureCode(t *testing.T) {
	b := New("url", "key", t.TempDir(), func() (string, error) { return "ticket", nil })
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan error, 1)
	go func() { done <- b.Run(ctx, broadcast.Job{RunID: "empty", AllowEmpty: true}, func() {}) }()
	var job *wire.Job
	for tries := 0; tries < 500; tries++ {
		job, _ = b.Poll(ctx, &wire.Worker{Protocol: wire.Protocol, Id: "worker"})
		if job.Id != "" {
			break
		}
		time.Sleep(time.Millisecond)
	}
	if job == nil || !job.AllowEmpty {
		t.Fatal("empty mode missing from worker job", job)
	}
	if _, err := b.Report(ctx, &wire.Output{Id: job.Id, Lease: job.Lease, Failure: "host_media_missing"}); err != nil {
		t.Fatal(err)
	}
	if err := <-done; err == nil || err.Error() != "host_media_missing" {
		t.Fatal("failure code lost", err)
	}
	cancel()
}

func TestParticipantsAndConfigure(t *testing.T) {
	b := New("url", "key", t.TempDir(), func() (string, error) { return "ticket", nil })
	initial, _, _ := b.Snapshot()
	if initial.Revision != 1 || !maps.Equal(initial.Levels, map[string]int32{"host": 100}) {
		t.Fatal("invalid initial mix", initial)
	}
	initial.Levels["host"] = 0
	current, _, _ := b.Snapshot()
	if current.Levels["host"] != 100 {
		t.Fatal("snapshot aliases participant levels")
	}
	if !b.EnsureParticipant("guest-b") || !b.EnsureParticipant("guest-a") {
		t.Fatal("valid guests rejected")
	}
	revision, _, _ := b.Snapshot()
	if !b.EnsureParticipant("guest-a") || !b.EnsureParticipant("host") {
		t.Fatal("ensure must be idempotent")
	}
	if after, _, _ := b.Snapshot(); after.Revision != revision.Revision {
		t.Fatal("idempotent ensure changed revision")
	}
	if b.EnsureParticipant("guest") || b.EnsureParticipant("guest-") || b.EnsureParticipant("other") {
		t.Fatal("invalid participant accepted")
	}

	b.current = &session{id: "run", lease: "lease"}
	job, err := b.Poll(t.Context(), &wire.Worker{Protocol: wire.Protocol, Id: "worker"})
	if err != nil {
		t.Fatal(err)
	}
	if len(job.Levels) != 3 || job.Levels[0].Identity != "host" || job.Levels[1].Identity != "guest-a" || job.Levels[2].Identity != "guest-b" {
		t.Fatal("participant order is not deterministic", job.Levels)
	}
	for _, level := range job.Levels {
		if level.Gain != 100 {
			t.Fatal("new participant gain is not 100", level)
		}
	}

	levels := map[string]int32{"host": 75, "guest-a": 0, "guest-b": 200}
	if b.Configure(Mix{Scene: "grid", Levels: levels, Revision: revision.Revision - 1}) {
		t.Fatal("stale revision accepted")
	}
	for _, invalid := range []Mix{
		{Scene: "grid", Levels: map[string]int32{"host": 100, "guest-a": 100, "guest-impostor": 100}, Revision: revision.Revision},
		{Scene: "missing", Levels: levels, Revision: revision.Revision},
		{Scene: "grid", Revision: revision.Revision},
		{Scene: "grid", Levels: map[string]int32{"guest-a": 100}, Revision: revision.Revision},
		{Scene: "grid", Levels: map[string]int32{"host": 100, "guest": 100}, Revision: revision.Revision},
		{Scene: "grid", Levels: map[string]int32{"host": -1}, Revision: revision.Revision},
		{Scene: "grid", Levels: map[string]int32{"host": 201}, Revision: revision.Revision},
	} {
		if b.Configure(invalid) {
			t.Fatal("invalid configuration accepted", invalid)
		}
	}
	tooMany := map[string]int32{"host": 100}
	for i := 0; i < maxParticipants; i++ {
		tooMany[fmt.Sprintf("guest-%02d", i)] = 100
	}
	if b.Configure(Mix{Scene: "grid", Levels: tooMany, Revision: revision.Revision}) {
		t.Fatal("participant limit not enforced")
	}
	if !b.Configure(Mix{Scene: "inset", Levels: levels, Revision: revision.Revision}) {
		t.Fatal("valid configuration rejected")
	}
	levels["host"] = 200
	configured, _, _ := b.Snapshot()
	if configured.Scene != "inset" || configured.Revision != revision.Revision+1 || !maps.Equal(configured.Levels, map[string]int32{"host": 75, "guest-a": 0, "guest-b": 200}) {
		t.Fatal("configuration not applied as a full snapshot", configured)
	}
	job, err = b.Poll(t.Context(), &wire.Worker{Protocol: wire.Protocol, Id: "worker"})
	if err != nil {
		t.Fatal(err)
	}
	for _, level := range job.Levels {
		if level.Gain != configured.Levels[level.Identity] {
			t.Fatal("worker received the wrong participant gain", level)
		}
	}

	revision = configured
	if b.RemoveParticipant("host") || b.RemoveParticipant("guest") {
		t.Fatal("required host or invalid identity removed")
	}
	if !b.RemoveParticipant("guest-a") || !b.RemoveParticipant("guest-a") {
		t.Fatal("remove must be idempotent")
	}
	after, _, _ := b.Snapshot()
	if after.Revision != revision.Revision+1 || maps.Equal(after.Levels, revision.Levels) || len(after.Levels) != 2 {
		t.Fatal("guest removal did not update the mix exactly once", after)
	}
}

func TestParticipantLimitAndConcurrentUpdates(t *testing.T) {
	b := New("url", "key", t.TempDir(), func() (string, error) { return "ticket", nil })
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			if !b.EnsureParticipant("guest-shared") {
				t.Error("concurrent ensure failed")
			}
		})
	}
	wg.Wait()
	mix, _, _ := b.Snapshot()
	if mix.Revision != 2 {
		t.Fatal("concurrent ensure produced duplicate revisions", mix.Revision)
	}
	for i := 1; i < maxParticipants-1; i++ {
		if !b.EnsureParticipant(fmt.Sprintf("guest-%02d", i)) {
			t.Fatal("participant below limit rejected", i)
		}
	}
	before, _, _ := b.Snapshot()
	if b.EnsureParticipant("guest-overflow") {
		t.Fatal("participant above limit accepted")
	}
	if after, _, _ := b.Snapshot(); after.Revision != before.Revision {
		t.Fatal("rejected participant changed revision")
	}
	for range 8 {
		wg.Go(func() {
			if !b.RemoveParticipant("guest-shared") {
				t.Error("concurrent remove failed")
			}
		})
	}
	wg.Wait()
	after, _, _ := b.Snapshot()
	if after.Revision != before.Revision+1 {
		t.Fatal("concurrent remove produced duplicate revisions", after.Revision)
	}
}

func TestRecordingFailure(t *testing.T) {
	var rec recorder
	rec.start(t.TempDir() + "/invalid\x00")
	<-rec.done
	if status, _ := rec.status(); status != "failed" {
		t.Fatal("missing recording failure")
	}
}

func TestWaitForRevokedHostIsRunScoped(t *testing.T) {
	b := New("url", "key", t.TempDir(), func() (string, error) { return "token", nil })
	b.current = &session{id: "current"}
	check := func(want bool) {
		t.Helper()
		job, err := b.Poll(t.Context(), &wire.Worker{Id: "worker", Protocol: wire.Protocol})
		if err != nil || job.Id != "current" || job.WaitForHost != want {
			t.Fatalf("unexpected handover state %v, err %v", job.WaitForHost, err)
		}
	}
	b.WaitForHost("old", true)
	check(false)
	b.WaitForHost("current", true)
	check(true)
	b.WaitForHost("old", false)
	check(true)
	b.WaitForHost("current", false)
	check(false)
}
