package room

import (
	"crypto/rand"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/shanth1/podcaster/station/internal/auth"
)

const (
	MaxGuests       = 8
	MaxInvitations  = 16
	initialRevision = 1
)

// Guest is a durable right to reconnect, not proof of an active WebRTC peer.
type Guest struct {
	ID       string `json:"id"`
	Identity string `json:"identity"`
	Name     string `json:"name"`
	State    string `json:"state"`
	CallID   string `json:"-"`

	inviteCode string
	invitePin  string
}

type guestInvite struct {
	offer auth.Invitation
}

type CallSnapshot struct {
	ID          string            `json:"id"`
	Revision    uint64            `json:"revision"`
	Capacity    int               `json:"capacity"`
	Invitations []auth.Invitation `json:"invitations"`
	Guests      []Guest           `json:"guests"`
}

// Call owns invitations and reconnect memberships. Publishers and media
// connections are deliberately separate: issuing a ticket is not presence.
type Call struct {
	mu      sync.Mutex
	id      string
	version uint64
	invites map[string]guestInvite
	guests  map[string]*Guest
}

func NewCall() *Call {
	return &Call{id: rand.Text(), version: initialRevision, invites: make(map[string]guestInvite), guests: make(map[string]*Guest)}
}

func (c *Call) ID() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.id
}

func (c *Call) Snapshot() CallSnapshot {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.snapshotLocked(time.Now())
}

func (c *Call) snapshotLocked(now time.Time) CallSnapshot {
	c.expireLocked(now)
	out := CallSnapshot{ID: c.id, Revision: c.version, Capacity: MaxGuests, Invitations: []auth.Invitation{}, Guests: []Guest{}}
	for _, invite := range c.invites {
		out.Invitations = append(out.Invitations, invite.offer)
	}
	for _, guest := range c.guests {
		out.Guests = append(out.Guests, *guest)
	}
	slices.SortFunc(out.Invitations, func(a, b auth.Invitation) int { return strings.Compare(a.ID, b.ID) })
	slices.SortFunc(out.Guests, func(a, b Guest) int { return strings.Compare(a.ID, b.ID) })
	return out
}

func (c *Call) expireLocked(now time.Time) {
	for id, invite := range c.invites {
		if !now.Before(invite.offer.Expires) {
			delete(c.invites, id)
			c.version++
		}
	}
}

func (c *Call) Issue(revision uint64) (auth.Invitation, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.expireLocked(time.Now())
	if revision != c.version {
		return auth.Invitation{}, errRevision
	}
	if len(c.invites) >= MaxInvitations || len(c.invites)+len(c.guests) >= MaxGuests {
		return auth.Invitation{}, errCapacity
	}
	offer, err := auth.Issue()
	if err != nil {
		return auth.Invitation{}, err
	}
	for _, pending := range c.invites {
		if pending.offer.Pin == offer.Pin {
			return auth.Invitation{}, &CallError{"pin_collision"}
		}
	}
	c.invites[offer.ID] = guestInvite{offer: offer}
	c.version++
	return offer, nil
}

func (c *Call) RevokeInvitation(id string, revision uint64) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.expireLocked(time.Now())
	if revision != c.version || c.invites[id].offer.ID == "" {
		return false
	}
	delete(c.invites, id)
	c.version++
	return true
}

// Redeem consumes an invitation once. A browser already holding the resulting
// membership may repeat its original URL without consuming it again.
func (c *Call) Redeem(code, resume string) (Guest, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.expireLocked(time.Now())
	if current := c.guests[resume]; current != nil {
		if code == "" || auth.Equal(current.inviteCode, code) || auth.Equal(current.invitePin, code) {
			return *current, true
		}
		return Guest{}, false
	}
	if code == "" || len(c.guests) >= MaxGuests {
		return Guest{}, false
	}
	for id, invite := range c.invites {
		if !invite.offer.Accept(code) {
			continue
		}
		delete(c.invites, id)
		membershipID := rand.Text()
		guest := &Guest{ID: membershipID, Identity: "guest-" + membershipID, Name: suffix(membershipID), State: "active", CallID: c.id, inviteCode: invite.offer.Code, invitePin: invite.offer.Pin}
		c.guests[membershipID] = guest
		c.version++
		return *guest, true
	}
	return Guest{}, false
}

func (c *Call) Guest(id string) (Guest, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	guest, ok := c.guests[id]
	if !ok {
		return Guest{}, false
	}
	return *guest, true
}

func (c *Call) Valid(id, callID string) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	guest, ok := c.guests[id]
	return ok && c.id == callID && guest.CallID == callID
}

func (c *Call) Kick(id string, revision uint64) (Guest, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.expireLocked(time.Now())
	if revision != c.version {
		return Guest{}, false
	}
	guest, ok := c.guests[id]
	if !ok {
		return Guest{}, true
	}
	delete(c.guests, id)
	c.version++
	return *guest, true
}

// Close only the call and roster that the host confirmed. The previous
// snapshot identifies the media room and channels requiring cleanup.
func (c *Call) Close(id string, revision uint64) (CallSnapshot, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := time.Now()
	c.expireLocked(now)
	if c.id != id || c.version != revision {
		return CallSnapshot{}, errRevision
	}
	old := c.snapshotLocked(now)
	c.id = rand.Text()
	c.invites = make(map[string]guestInvite)
	c.guests = make(map[string]*Guest)
	c.version++
	return old, nil
}

var (
	errRevision = &CallError{"revision_conflict"}
	errCapacity = &CallError{"capacity"}
)

type CallError struct{ Code string }

func (e *CallError) Error() string { return e.Code }

func IsRevision(err error) bool { return err == errRevision }
func IsCapacity(err error) bool { return err == errCapacity }

func suffix(id string) string {
	if len(id) > 4 {
		id = id[:4]
	}
	return strings.ToUpper(id)
}
