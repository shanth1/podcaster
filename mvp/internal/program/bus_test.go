package program

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/mvp/internal/wire"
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
			job, _ = b.Poll(ctx, &wire.Worker{Id: "worker"})
			if job.Id != "" {
				break
			}
			time.Sleep(time.Millisecond)
		}
		if job.Id == "" {
			t.Fatal("worker never assigned")
		}
		other, _ := b.Poll(ctx, &wire.Worker{Id: "other"})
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

func TestRecordingFailure(t *testing.T) {
	var rec recording
	rec.start(t.TempDir() + "/invalid\x00")
	<-rec.done
	if status, _ := rec.status(); status != "failed" {
		t.Fatal("missing recording failure")
	}
}
