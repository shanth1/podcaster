package studio

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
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

func (s *Server) updateSource(w http.ResponseWriter, key, call, session string, input sourceInput) {
	if len(input.Client) != 36 {
		httpapi.Error(w, 400, "invalid_source")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	input.Client = session + input.Client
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
	session := ""
	if s.cfg.Access != nil {
		session = s.cfg.Access.Identity(r).Session
		if session == "" {
			httpapi.Error(w, 403, "host_required")
			return
		}
	}
	s.updateSource(w, "host", s.call.ID(), session, input)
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
	s.updateSource(w, guest.ID, guest.CallID, "", input)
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
	session := ""
	if s.cfg.Access != nil {
		session = s.cfg.Access.Identity(r).Session
		if session == "" {
			httpapi.Error(w, 403, "host_required")
			return
		}
		client = session + client
		s.publisherMu.Lock()
		defer s.publisherMu.Unlock()
	}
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
	s.ticket(w, call, "host", "host", session, func() bool {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.call.ID() != call || !s.sourceSnapshot("host", client, call, time.Now()).Owned {
			return false
		}
		if s.cfg.Access != nil {
			if !s.cfg.Access.ValidSession(session) {
				return false
			}
			s.publisherSession, s.publisherCall = session, call
			st, _, _ := s.runs.Snapshot(s.cfg.Room)
			s.bus.WaitForHost(st.RunID, false)
		}
		return true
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
	s.ticket(w, guest.CallID, guest.Identity, "guest", "", func() bool {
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
			s.expirePublisher()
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

// A revoked source must not reconnect using a still signed media ticket.
// Serialize removal with issuing the next host ticket for the shared source.
func (s *Server) expirePublisher() {
	if s.cfg.Access == nil {
		return
	}
	s.publisherMu.Lock()
	defer s.publisherMu.Unlock()
	if s.publisherSession == "" || s.cfg.Access.ValidSession(s.publisherSession) {
		return
	}
	if s.publisherCall == s.call.ID() {
		st, _, _ := s.runs.Snapshot(s.cfg.Room)
		if st.Phase == broadcast.Live {
			s.bus.WaitForHost(st.RunID, true)
		}
		s.mu.Lock()
		if strings.HasPrefix(s.sourceLease["host"].client, s.publisherSession) {
			delete(s.sourceLease, "host")
		}
		s.mu.Unlock()
		if err := s.media.DisconnectParticipant(s.publisherCall, "host"); err != nil {
			return
		}
	}
	s.publisherSession, s.publisherCall = "", ""
}
