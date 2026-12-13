package memory

import (
	"github.com/shanth1/podcaster/station/internal/broadcast"
	"sync"
)

type record struct {
	state   broadcast.State
	changed chan struct{}
}

type Store struct {
	mu      sync.RWMutex
	records map[string]record
}

func New(rooms []string) *Store {
	s := &Store{records: make(map[string]record)}
	for _, id := range rooms {
		s.records[id] = record{state: broadcast.State{Room: id, Phase: broadcast.Idle}, changed: make(chan struct{})}
	}
	return s
}

func (s *Store) Snapshot(room string) (broadcast.State, <-chan struct{}, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	r, ok := s.records[room]
	return r.state, r.changed, ok
}

func (s *Store) Save(state broadcast.State) {
	s.mu.Lock()
	defer s.mu.Unlock()
	close(s.records[state.Room].changed)
	s.records[state.Room] = record{state: state, changed: make(chan struct{})}
}
