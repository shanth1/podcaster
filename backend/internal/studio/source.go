package studio

import (
	"context"
	"net/http"
	"time"

	"github.com/shanth1/podcaster/station/internal/httpapi"
	"github.com/shanth1/podcaster/station/internal/video"
)

const hostSourceTTL = 12 * time.Second

type hostSource struct {
	client  string
	call    string
	expires time.Time
	joined  bool
}

type sourceState struct {
	Active bool `json:"active"`
	Owned  bool `json:"owned"`
	Joined bool `json:"joined"`
}

type sourceInput struct {
	Client  string `json:"client"`
	Claim   bool   `json:"claim"`
	Release bool   `json:"release"`
	Joined  bool   `json:"joined"`
	Force   bool   `json:"force"`
}

// sourceSnapshot must be called with s.mu held.
func (s *Server) sourceSnapshot(key, client, call string, at time.Time) sourceState {
	lease := s.sourceLease[key]
	if lease.client == "" || at.After(lease.expires) || lease.call != call {
		delete(s.sourceLease, key)
		lease = hostSource{}
	}
	return sourceState{Active: lease.client != "", Owned: lease.client != "" && lease.client == client, Joined: lease.client != "" && lease.joined}
}

func (s *Server) updateSource(w http.ResponseWriter, key, call string, input sourceInput) {
	if len(input.Client) != 36 {
		httpapi.Error(w, 400, "invalid_source")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	state := s.sourceSnapshot(key, input.Client, call, now)
	if input.Release {
		if state.Owned {
			delete(s.sourceLease, key)
		}
	} else if input.Claim && (input.Force || !state.Active || state.Owned) {
		s.sourceLease[key] = hostSource{client: input.Client, call: call, expires: now.Add(hostSourceTTL), joined: input.Joined}
	} else if state.Owned {
		lease := s.sourceLease[key]
		lease.expires = now.Add(hostSourceTTL)
		lease.joined = input.Joined
		s.sourceLease[key] = lease
	}
	httpapi.JSON(w, 200, s.sourceSnapshot(key, input.Client, call, now))
}

// Source separates shared control tabs from the single publisher belonging to
// one membership. Another membership never competes for the same lease.
func (s *Server) source(w http.ResponseWriter, r *http.Request) {
	var input sourceInput
	if !httpapi.Decode(w, r, &input) {
		return
	}
	s.updateSource(w, "host", s.call.ID(), input)
}

func (s *Server) guestSource(w http.ResponseWriter, r *http.Request) {
	guest, ok := s.currentGuest(r)
	if !ok {
		httpapi.Error(w, 403, "access_required")
		return
	}
	var input sourceInput
	if !httpapi.Decode(w, r, &input) {
		return
	}
	s.updateSource(w, guest.ID, guest.CallID, input)
}

func validClient(w http.ResponseWriter, r *http.Request) (string, bool) {
	var input struct {
		Client string `json:"client"`
	}
	if !httpapi.Decode(w, r, &input) {
		return "", false
	}
	if len(input.Client) != 36 {
		httpapi.Error(w, 400, "invalid_source")
		return "", false
	}
	return input.Client, true
}

func (s *Server) joinHost(w http.ResponseWriter, r *http.Request) {
	client, ok := validClient(w, r)
	if !ok {
		return
	}
	call := s.call.ID()
	s.mu.Lock()
	state := s.sourceSnapshot("host", client, call, time.Now())
	if state.Owned {
		lease := s.sourceLease["host"]
		lease.expires = time.Now().Add(hostSourceTTL)
		s.sourceLease["host"] = lease
	}
	s.mu.Unlock()
	if !state.Owned {
		httpapi.Error(w, 409, "source_busy")
		return
	}
	s.ticket(w, call, "host", "host", func() bool {
		s.mu.Lock()
		defer s.mu.Unlock()
		return s.call.ID() == call && s.sourceSnapshot("host", client, call, time.Now()).Owned
	})
}

func (s *Server) joinGuest(w http.ResponseWriter, r *http.Request) {
	guest, ok := s.currentGuest(r)
	if !ok {
		httpapi.Error(w, 403, "access_required")
		return
	}
	client, ok := validClient(w, r)
	if !ok {
		return
	}
	s.mu.Lock()
	state := s.sourceSnapshot(guest.ID, client, guest.CallID, time.Now())
	s.mu.Unlock()
	if !state.Owned {
		httpapi.Error(w, 409, "source_busy")
		return
	}
	s.ticket(w, guest.CallID, guest.Identity, "guest", func() bool {
		if !s.call.Valid(guest.ID, guest.CallID) {
			return false
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		return s.sourceSnapshot(guest.ID, client, guest.CallID, time.Now()).Owned
	})
}

// The RPC runs outside the mutation lock. Never apply observations to a
// different call, or interpret a transient API failure as everyone leaving.
func (s *Server) MonitorSources(ctx context.Context, publishers func(string) (video.Publications, error)) {
	tick := time.NewTicker(600 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			call := s.call.ID()
			present, err := publishers(call)
			if err != nil {
				continue
			}
			s.changes.Lock()
			if s.call.ID() == call {
				s.bus.SyncSources(present)
			}
			s.changes.Unlock()
		}
	}
}
