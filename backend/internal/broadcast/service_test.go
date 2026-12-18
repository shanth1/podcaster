package broadcast_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/broadcast/memory"
)

type manual struct{ signals chan func() }

func (m manual) Run(ctx context.Context, job broadcast.Job, ready func()) error {
	m.signals <- ready
	<-ctx.Done()
	return ctx.Err()
}

func waitPhase(t *testing.T, s *broadcast.Service, phase broadcast.Phase) broadcast.State {
	t.Helper()
	deadline := time.After(time.Second)
	for {
		st, changed, _ := s.Snapshot("a")
		if st.Phase == phase {
			return st
		}
		select {
		case <-changed:
		case <-deadline:
			t.Fatalf("expected %s, got %+v", phase, st)
		}
	}
}

func TestLateReadyAndStaleStop(t *testing.T) {
	worker := manual{make(chan func(), 2)}
	svc := broadcast.New(memory.New([]string{"a"}), worker)
	defer svc.Close()
	first, err := svc.Start("a", "orbit", "first")
	if err != nil {
		t.Fatal(err)
	}
	late := <-worker.signals
	if first.Phase != broadcast.Starting {
		t.Fatal(first)
	}
	if _, err := svc.Stop("a", first.RunID); err != nil {
		t.Fatal(err)
	}
	late()
	ended := waitPhase(t, svc, broadcast.Ended)
	if ended.Version != 3 {
		t.Fatalf("late LIVE transition: %+v", ended)
	}
	if _, err := svc.Stop("a", first.RunID); err != nil {
		t.Fatal(err)
	}
	next, err := svc.Start("a", "orbit", "second")
	if err != nil || next.RunID == first.RunID {
		t.Fatal(next, err)
	}
	late()
	if st, _, _ := svc.Snapshot("a"); st.Phase != broadcast.Starting {
		t.Fatal(st)
	}
	if _, err := svc.Stop("a", first.RunID); !errors.Is(err, broadcast.ErrConflict) {
		t.Fatal(err)
	}
	ready := <-worker.signals
	ready()
	ready()
	if live := waitPhase(t, svc, broadcast.Live); live.Version != 5 {
		t.Fatal(live)
	}
}

type preparedJob struct {
	manual
	jobs chan broadcast.Job
}

func (m preparedJob) Run(ctx context.Context, job broadcast.Job, ready func()) error {
	m.jobs <- job
	return m.manual.Run(ctx, job, ready)
}

func TestPrivatePreviewLifecycle(t *testing.T) {
	worker := preparedJob{manual: manual{make(chan func(), 4)}, jobs: make(chan broadcast.Job, 4)}
	svc := broadcast.New(memory.New([]string{"a"}), worker)
	defer svc.Close()
	first, err := svc.Prepare("a", "orbit", "prepare", true)
	if err != nil || first.Phase != broadcast.Preparing {
		t.Fatal(first, err)
	}
	duplicate, err := svc.Prepare("a", "orbit", "prepare", true)
	if err != nil || duplicate.RunID != first.RunID {
		t.Fatal("prepare was not idempotent", duplicate, err)
	}
	job := <-worker.jobs
	if !job.AllowEmpty {
		t.Fatal("empty mode was not passed to the engine")
	}
	ready := <-worker.signals
	ready()
	if st := waitPhase(t, svc, broadcast.Ready); st.RunID != first.RunID {
		t.Fatal(st)
	}
	live, err := svc.Publish("a", first.RunID)
	if err != nil || live.Phase != broadcast.Live {
		t.Fatal(live, err)
	}
	again, err := svc.Publish("a", first.RunID)
	if err != nil || again.Version != live.Version {
		t.Fatal("publish was not idempotent", again, err)
	}
	if _, err := svc.Stop("a", first.RunID); err != nil {
		t.Fatal(err)
	}
	waitPhase(t, svc, broadcast.Ended)
}

func TestPublishDuringPreparationAndLateReady(t *testing.T) {
	worker := manual{make(chan func(), 1)}
	svc := broadcast.New(memory.New([]string{"a"}), worker)
	defer svc.Close()
	st, err := svc.Prepare("a", "orbit", "prepare", false)
	if err != nil {
		t.Fatal(err)
	}
	ready := <-worker.signals
	if _, err := svc.Publish("a", st.RunID); err != nil {
		t.Fatal(err)
	}
	ready()
	waitPhase(t, svc, broadcast.Live)
	if _, err := svc.Publish("a", "stale"); !errors.Is(err, broadcast.ErrConflict) {
		t.Fatal(err)
	}
}

type failingEngine struct{ err error }

func (f failingEngine) Run(context.Context, broadcast.Job, func()) error { return f.err }

func TestFailureCode(t *testing.T) {
	for input, want := range map[string]string{"host_media_missing": "host_media_missing", "gpu_failed": "gpu_failed", "private error": "worker_failed"} {
		t.Run(input, func(t *testing.T) {
			svc := broadcast.New(memory.New([]string{"a"}), failingEngine{errors.New(input)})
			defer svc.Close()
			if _, err := svc.Start("a", "orbit", "start"); err != nil {
				t.Fatal(err)
			}
			if st := waitPhase(t, svc, broadcast.Failed); st.Failure != want {
				t.Fatal(st)
			}
		})
	}
}

func TestConcurrentStartAndShutdown(t *testing.T) {
	worker := manual{make(chan func(), 32)}
	svc := broadcast.New(memory.New([]string{"a"}), worker)
	var wg sync.WaitGroup
	ids := make(chan string, 32)
	for range 32 {
		wg.Go(func() {
			st, err := svc.Start("a", "orbit", "one")
			if err != nil {
				t.Error(err)
			}
			ids <- st.RunID
		})
	}
	wg.Wait()
	close(ids)
	current, _, _ := svc.Snapshot("a")
	for id := range ids {
		if id == "" || id != current.RunID {
			t.Errorf("duplicate %s", id)
		}
	}
	if _, err := svc.Start("a", "orbit", "other"); !errors.Is(err, broadcast.ErrConflict) {
		t.Fatal(err)
	}
	svc.Close()
	if len(worker.signals) != 1 {
		t.Fatal("unexpected worker count")
	}
	if _, err := svc.Start("a", "orbit", "two"); !errors.Is(err, broadcast.ErrClosed) {
		t.Fatal(err)
	}
}
