package studio

import (
	"net/http"
	"time"

	"github.com/shanth1/podcaster/station/internal/httpapi"
)

const hostSourceTTL = 12 * time.Second

type hostSource struct {
	client  string
	expires time.Time
	joined  bool
}

type sourceState struct {
	Active bool `json:"active"`
	Owned  bool `json:"owned"`
	Joined bool `json:"joined"`
}

func (s *Server) sourceSnapshot(client string, at time.Time) sourceState {
	if s.sourceLease.client == "" || at.After(s.sourceLease.expires) {
		s.sourceLease = hostSource{}
	}
	return sourceState{
		Active: s.sourceLease.client != "",
		Owned:  s.sourceLease.client != "" && s.sourceLease.client == client,
		Joined: s.sourceLease.client != "" && s.sourceLease.joined,
	}
}

// source separates the shared control surface from the single host publisher.
// Control tabs may be opened freely; only the lease owner may open devices or
// join LiveKit with the host identity. Owner claims also renew the lease.
func (s *Server) source(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Client  string `json:"client"`
		Claim   bool   `json:"claim"`
		Release bool   `json:"release"`
		Joined  bool   `json:"joined"`
	}
	if !httpapi.Decode(w, r, &input) {
		return
	}
	if len(input.Client) != 36 {
		httpapi.Error(w, 400, "invalid_source")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	state := s.sourceSnapshot(input.Client, now)
	if input.Release {
		if state.Owned {
			s.sourceLease = hostSource{}
		}
	} else if input.Claim && (!state.Active || state.Owned) {
		s.sourceLease = hostSource{client: input.Client, expires: now.Add(hostSourceTTL), joined: input.Joined}
	}
	httpapi.JSON(w, 200, s.sourceSnapshot(input.Client, now))
}

func (s *Server) joinHost(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Client string `json:"client"`
	}
	if !httpapi.Decode(w, r, &input) {
		return
	}
	if len(input.Client) != 36 {
		httpapi.Error(w, 400, "invalid_source")
		return
	}
	s.mu.Lock()
	state := s.sourceSnapshot(input.Client, time.Now())
	if state.Owned {
		s.sourceLease.expires = time.Now().Add(hostSourceTTL)
	}
	s.mu.Unlock()
	if !state.Owned {
		httpapi.Error(w, 409, "source_busy")
		return
	}
	s.join(w, "host")
}
