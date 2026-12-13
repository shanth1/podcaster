package broadcast

import (
	"context"
	"crypto/rand"
	"errors"
	"slices"
	"sync"
)

type Phase string

const (
	Idle     Phase = "idle"
	Starting Phase = "starting"
	Live     Phase = "live"
	Stopping Phase = "stopping"
	Ended    Phase = "ended"
	Failed   Phase = "failed"
)

var (
	ErrConflict = errors.New("run conflict")
	ErrUnknown  = errors.New("unknown room")
	ErrClosed   = errors.New("service stopped")
)

type State struct {
	Room    string `json:"room"`
	RunID   string `json:"runId,omitempty"`
	Scene   string `json:"scene,omitempty"`
	Phase   Phase  `json:"phase"`
	Version uint64 `json:"version"`
	Failure string `json:"failure,omitempty"`
}

type Job struct{ Room, RunID, Scene string }

// Run owns all job resources until it returns. Ready confirms the first output.
type Engine interface {
	Run(ctx context.Context, job Job, ready func()) error
}

// The signal closes on the next change. Reading both together avoids missed updates.
type Store interface {
	Snapshot(room string) (State, <-chan struct{}, bool)
	Save(State)
}

type Service struct {
	store   Store
	engine  Engine
	mu      sync.Mutex
	jobs    map[string]context.CancelFunc
	keys    map[string][]string
	closed  bool
	workers sync.WaitGroup
}

func New(store Store, engine Engine) *Service {
	return &Service{store: store, engine: engine, jobs: make(map[string]context.CancelFunc), keys: make(map[string][]string)}
}

func (s *Service) Snapshot(room string) (State, <-chan struct{}, bool) {
	return s.store.Snapshot(room)
}

func (s *Service) Start(room, scene, key string) (State, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return State{}, ErrClosed
	}
	prev, _, ok := s.store.Snapshot(room)
	if !ok {
		return State{}, ErrUnknown
	}
	keys := s.keys[room]
	if len(keys) > 0 && keys[len(keys)-1] == key && prev.Scene == scene {
		return prev, nil
	}
	if key == "" || s.jobs[room] != nil || slices.Contains(keys, key) {
		return State{}, ErrConflict
	}
	state := State{Room: room, RunID: rand.Text(), Scene: scene, Phase: Starting, Version: prev.Version + 1}
	ctx, cancel := context.WithCancel(context.Background())
	s.jobs[room] = cancel
	keys = append(keys, key)
	s.keys[room] = keys[max(0, len(keys)-64):]
	s.store.Save(state)
	job := Job{Room: room, RunID: state.RunID, Scene: scene}
	s.workers.Go(func() {
		defer cancel()
		err := s.engine.Run(ctx, job, func() { s.ready(job) })
		s.finish(job, err)
	})
	return state, nil
}

func (s *Service) ready(job Job) {
	s.mu.Lock()
	defer s.mu.Unlock()
	st, _, _ := s.store.Snapshot(job.Room)
	if st.RunID != job.RunID || st.Phase != Starting {
		return
	}
	st.Phase = Live
	st.Version++
	s.store.Save(st)
}

func (s *Service) finish(job Job, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	st, _, _ := s.store.Snapshot(job.Room)
	if st.RunID != job.RunID {
		return
	}
	delete(s.jobs, job.Room)
	if st.Phase == Stopping || s.closed {
		st.Phase = Ended
	} else {
		st.Phase = Failed
		st.Failure = "worker_exited"
		if err != nil {
			st.Failure = "worker_failed"
		}
	}
	st.Version++
	s.store.Save(st)
}

func (s *Service) Stop(room, runID string) (State, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	st, _, ok := s.store.Snapshot(room)
	if !ok {
		return State{}, ErrUnknown
	}
	if runID == "" || st.RunID != runID {
		return State{}, ErrConflict
	}
	if st.Phase == Starting || st.Phase == Live {
		st.Phase = Stopping
		st.Version++
		s.store.Save(st)
		s.jobs[room]()
	}
	return st, nil
}

func (s *Service) Close() {
	s.mu.Lock()
	s.closed = true
	for _, cancel := range s.jobs {
		cancel()
	}
	s.mu.Unlock()
	s.workers.Wait()
}
