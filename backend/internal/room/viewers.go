package room

import (
	"crypto/rand"
	"errors"
	"sync"
	"time"

	"github.com/shanth1/podcaster/station/internal/auth"
)

const MaxViewerSessions = 4096

type ViewerSession struct {
	ID      string `json:"id"`
	Cohort  string `json:"-"`
	expires time.Time
}

type ViewerSnapshot struct {
	Mode       string           `json:"mode"`
	Revision   uint64           `json:"revision"`
	Invitation *auth.Invitation `json:"invitation,omitempty"`
	Sessions   int              `json:"sessions"`
}

// Viewers separates the public/code policy, the reusable entry invitation and
// individual anonymous browser sessions. Replacing a link never implicitly
// revokes people who already redeemed it.
type Viewers struct {
	mu       sync.Mutex
	mode     string
	version  uint64
	invite   *auth.Invitation
	sessions map[string]ViewerSession
}

func NewViewers(open bool) *Viewers {
	mode := "code"
	if open {
		mode = "open"
	}
	return &Viewers{mode: mode, version: initialRevision, sessions: make(map[string]ViewerSession)}
}

func (v *Viewers) Snapshot() ViewerSnapshot {
	v.mu.Lock()
	defer v.mu.Unlock()
	v.expireLocked(time.Now())
	return v.snapshotLocked()
}

func (v *Viewers) Access(sessionID string) bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.mode == "open" {
		return true
	}
	session, ok := v.sessions[sessionID]
	return ok && time.Now().Before(session.expires)
}

func (v *Viewers) Redeem(code string) (ViewerSession, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	v.expireLocked(time.Now())
	if v.mode != "code" || v.invite == nil || !v.invite.Accept(code) {
		return ViewerSession{}, errors.New("invalid_key")
	}
	return v.addLocked(v.invite.ID)
}

func (v *Viewers) addLocked(cohort string) (ViewerSession, error) {
	if len(v.sessions) >= MaxViewerSessions {
		return ViewerSession{}, errCapacity
	}
	id := rand.Text()
	session := ViewerSession{ID: id, Cohort: cohort, expires: time.Now().Add(7 * 24 * time.Hour)}
	v.sessions[id] = session
	return session, nil
}

func (v *Viewers) SetMode(mode string, revision uint64) (ViewerSnapshot, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	v.expireLocked(time.Now())
	if revision != v.version {
		return ViewerSnapshot{}, errRevision
	}
	if mode != "open" && mode != "code" {
		return ViewerSnapshot{}, errors.New("invalid_mode")
	}
	if v.mode != mode {
		v.mode = mode
		v.version++
	}
	return v.snapshotLocked(), nil
}

func (v *Viewers) Issue(revision uint64) (auth.Invitation, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	v.expireLocked(time.Now())
	if revision != v.version {
		return auth.Invitation{}, errRevision
	}
	if v.mode != "code" {
		return auth.Invitation{}, errors.New("public_access")
	}
	offer, err := auth.Issue()
	if err != nil {
		return auth.Invitation{}, err
	}
	v.invite = &offer
	v.version++
	return offer, nil
}

// Temporary grants can still be withdrawn after a link expires or is replaced.
func (v *Viewers) Revoke(revision uint64, revokeSessions bool) error {
	v.mu.Lock()
	defer v.mu.Unlock()
	v.expireLocked(time.Now())
	if revision != v.version {
		return errRevision
	}
	v.invite = nil
	if revokeSessions {
		clear(v.sessions)
	}
	v.version++
	return nil
}

func (v *Viewers) expireLocked(now time.Time) {
	for id, s := range v.sessions {
		if !now.Before(s.expires) {
			delete(v.sessions, id)
		}
	}
	if v.invite != nil && !now.Before(v.invite.Expires) {
		v.invite = nil
		v.version++
	}
}

func (v *Viewers) snapshotLocked() ViewerSnapshot {
	out := ViewerSnapshot{Mode: v.mode, Revision: v.version, Sessions: len(v.sessions)}
	if v.invite != nil {
		offer := *v.invite
		out.Invitation = &offer
	}
	return out
}
