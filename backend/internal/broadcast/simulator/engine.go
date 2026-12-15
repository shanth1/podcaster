package simulator

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/media/scenes"
)

type session struct {
	fail  chan struct{}
	frame []byte
}

type Engine struct {
	startup time.Duration
	scenes  map[string]scenes.Scene
	mu      sync.RWMutex
	runs    map[string]*session
}

func New(catalog []scenes.Scene, startup time.Duration) *Engine {
	e := &Engine{startup: startup, scenes: map[string]scenes.Scene{}, runs: map[string]*session{}}
	for _, s := range catalog {
		e.scenes[s.ID] = s
	}
	return e
}

func (e *Engine) Run(ctx context.Context, job broadcast.Job, ready func()) error {
	scene, ok := e.scenes[job.Scene]
	if !ok {
		return errors.New("unknown scene")
	}
	r := &session{fail: make(chan struct{}, 1)}
	e.mu.Lock()
	e.runs[job.RunID] = r
	e.mu.Unlock()
	defer func() {
		e.mu.Lock()
		delete(e.runs, job.RunID)
		e.mu.Unlock()
	}()
	timer := time.NewTimer(e.startup)
	defer timer.Stop()
	for frame := 0; ; frame++ {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-r.fail:
			return errors.New("simulated signal loss")
		case <-timer.C:
			data := render(scene, frame)
			e.mu.Lock()
			r.frame = data
			e.mu.Unlock()
			if frame == 0 {
				ready()
			}
			timer.Reset(200 * time.Millisecond)
		}
	}
}

func (e *Engine) Frame(id string) []byte {
	e.mu.RLock()
	defer e.mu.RUnlock()
	if r := e.runs[id]; r != nil {
		return r.frame
	}
	return nil
}

func (e *Engine) Poster(id string) []byte {
	scene, ok := e.scenes[id]
	if !ok {
		return nil
	}
	return render(scene, 0)
}

func (e *Engine) Fail(id string) bool {
	e.mu.RLock()
	defer e.mu.RUnlock()
	r := e.runs[id]
	if r == nil {
		return false
	}
	select {
	case r.fail <- struct{}{}:
		return true
	default:
		return false
	}
}
