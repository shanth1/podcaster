package room

import (
	"testing"
	"time"
)

func TestCallSupportsIndependentGuestsAndResume(t *testing.T) {
	call := NewCall()
	firstOffer, err := call.Issue(1)
	if err != nil {
		t.Fatal(err)
	}
	secondOffer, err := call.Issue(2)
	if err != nil {
		t.Fatal(err)
	}
	first, ok := call.Redeem(firstOffer.Code, "")
	if !ok {
		t.Fatal("first invitation rejected")
	}
	second, ok := call.Redeem(secondOffer.Pin, "")
	if !ok {
		t.Fatal("second invitation rejected")
	}
	if first.ID == second.ID || first.Identity == second.Identity || first.Name == second.Name {
		t.Fatal("guest identities are not independent")
	}
	if _, ok := call.Guest(first.ID); !ok {
		t.Fatal("second guest replaced the first")
	}
	if repeated, ok := call.Redeem(firstOffer.Code, first.ID); !ok || repeated.ID != first.ID {
		t.Fatal("original URL did not resume the existing membership")
	}
	if _, ok := call.Redeem(firstOffer.Code, ""); ok {
		t.Fatal("consumed invitation was redeemed by another browser")
	}
	if _, ok := call.Redeem("", first.ID); !ok {
		t.Fatal("membership could not reconnect")
	}
	snapshot := call.Snapshot()
	if len(snapshot.Guests) != 2 || len(snapshot.Invitations) != 0 {
		t.Fatalf("unexpected snapshot: %+v", snapshot)
	}
}

func TestCallKickAndStaleMutations(t *testing.T) {
	call := NewCall()
	offer, err := call.Issue(1)
	if err != nil {
		t.Fatal(err)
	}
	guest, ok := call.Redeem(offer.Code, "")
	if !ok {
		t.Fatal("invitation rejected")
	}
	if _, err := call.Issue(1); !IsRevision(err) {
		t.Fatal("stale invitation write accepted")
	}
	otherOffer, err := call.Issue(3)
	if err != nil {
		t.Fatal(err)
	}
	other, ok := call.Redeem(otherOffer.Code, "")
	if !ok {
		t.Fatal("other invitation rejected")
	}
	removed, ok := call.Kick(guest.ID, 5)
	if !ok || removed.ID != guest.ID {
		t.Fatal("kick failed")
	}
	if _, ok := call.Guest(guest.ID); ok {
		t.Fatal("kicked membership still reconnects")
	}
	if _, ok := call.Guest(other.ID); !ok || call.ID() != other.CallID {
		t.Fatal("kick affected another guest or call")
	}
	if _, ok := call.Redeem("", guest.ID); ok {
		t.Fatal("terminal membership resumed")
	}
}

func TestCallCloseDoesNotReuseMediaGeneration(t *testing.T) {
	call := NewCall()
	old := call.ID()
	if _, err := call.Issue(1); err != nil {
		t.Fatal(err)
	}
	if _, err := call.Close(old, 1); !IsRevision(err) {
		t.Fatal("stale close accepted after roster change")
	}
	previous, err := call.Close(old, 2)
	if err != nil || previous.ID != old || len(previous.Invitations) != 1 {
		t.Fatal("close did not preserve the previous roster for cleanup")
	}
	if _, err := call.Close(old, call.Snapshot().Revision); !IsRevision(err) {
		t.Fatal("stale call ID accepted with a matching revision")
	}
	if call.ID() == old || call.ID() == "" {
		t.Fatal("call generation was not changed")
	}
	if got := call.Snapshot(); len(got.Guests) != 0 || len(got.Invitations) != 0 {
		t.Fatal("close retained memberships or invitations")
	}
}

func TestExpiredInvitationAndConcurrentRedemption(t *testing.T) {
	call := NewCall()
	expired, err := call.Issue(1)
	if err != nil {
		t.Fatal(err)
	}
	expired.Expires = time.Now().Add(-time.Minute)
	call.invites[expired.ID] = guestInvite{offer: expired}
	if _, ok := call.Redeem(expired.Pin, ""); ok {
		t.Fatal("expired invitation redeemed")
	}
	active, err := call.Issue(call.Snapshot().Revision)
	if err != nil {
		t.Fatal(err)
	}
	results := make(chan bool, 2)
	for _, code := range []string{active.Code, active.Pin} {
		go func() { _, ok := call.Redeem(code, ""); results <- ok }()
	}
	if (<-results) == (<-results) || len(call.Snapshot().Guests) != 1 {
		t.Fatal("expected exactly one successful redemption")
	}
}
