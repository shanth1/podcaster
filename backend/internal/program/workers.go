package program

import "time"

type worker struct {
	last        time.Time
	gpu, server bool
}

type Engines struct {
	CPU    bool `json:"cpu"`
	GPU    bool `json:"gpu"`
	Server bool `json:"server"`
}

func (b *Bus) engines() Engines {
	var e Engines
	for _, w := range b.workers {
		if b.now().Sub(w.last) <= 2*time.Second {
			e.CPU = true
			e.GPU = e.GPU || w.gpu
			e.Server = e.Server || w.server
		}
	}
	return e
}

func (b *Bus) Engines() Engines {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.engines()
}

// Decide only at acquisition. A new worker must never take a live lease.
func (b *Bus) eligible(w worker) bool {
	e := b.engines()
	switch b.mix.Engine {
	case "gpu":
		return w.gpu
	case "server":
		return w.server
	case "cpu":
		return w.server || !e.Server
	default:
		if e.GPU {
			return w.gpu
		}
		return w.server || !e.Server
	}
}

func (b *Bus) RendererStatus() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.workers) == 0 {
		return "unknown"
	}
	if s := b.current; s != nil && s.worker != "" {
		if b.now().Sub(b.workers[s.worker].last) <= 2*time.Second {
			return "healthy"
		}
	} else {
		for _, w := range b.workers {
			if b.now().Sub(w.last) <= 2*time.Second && b.eligible(w) {
				return "healthy"
			}
		}
	}
	return "unavailable"
}
