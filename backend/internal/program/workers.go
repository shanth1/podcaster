package program

import (
	"time"

	"github.com/shanth1/podcaster/station/internal/scenes"
)

type worker struct {
	last        time.Time
	gpu, server bool
}

type Engines struct {
	CPU    bool `json:"cpu"`
	GPU    bool `json:"gpu"`
	Server bool `json:"server"`
}

func (w worker) online(now time.Time) bool {
	return now.Sub(w.last) <= 2*time.Second
}

// The CPU modes identify different machines. A GPU-equipped worker can
// also compose on the CPU without restarting or changing registration.
func (w worker) capabilities() Engines {
	return Engines{CPU: !w.server, GPU: w.gpu, Server: w.server}
}

func (e Engines) supports(engine string) bool {
	switch engine {
	case "gpu":
		return e.GPU
	case "server":
		return e.Server
	case "cpu":
		return e.CPU
	default:
		return false
	}
}

func (b *Bus) engines(now time.Time) Engines {
	var e Engines
	for _, w := range b.workers {
		if w.online(now) {
			caps := w.capabilities()
			e.CPU = e.CPU || caps.CPU
			e.GPU = e.GPU || caps.GPU
			e.Server = e.Server || caps.Server
		}
	}
	return e
}

// Decide only at acquisition. A new worker must never take a live lease.
func (e Engines) target(mode string, gpuOnly bool) string {
	if mode != "auto" {
		return mode
	}
	if gpuOnly || e.GPU {
		return "gpu"
	}
	if e.Server {
		return "server"
	}
	return "cpu"
}

func (b *Bus) target(e Engines) string {
	scene, _ := scenes.Find(b.mix.Scene)
	return e.target(b.mix.Engine, scene.GPUOnly)
}

func (b *Bus) RendererStatus() string {
	status, _ := b.Renderers()
	return status
}

// Report availability and the selected mode from the same heartbeat snapshot.
func (b *Bus) Renderers() (string, Engines) {
	b.mu.Lock()
	defer b.mu.Unlock()
	now := b.now()
	e := b.engines(now)
	if len(b.workers) == 0 {
		return "unknown", e
	}
	if s := b.current; s != nil && s.worker != "" {
		if w, ok := b.workers[s.worker]; ok && w.online(now) {
			return "healthy", e
		}
	} else if e.supports(b.target(e)) {
		return "healthy", e
	}
	return "unavailable", e
}
