package room

import "testing"

func TestViewerModesInvitationsAndIdentity(t *testing.T) {
	viewers := NewViewers(false)
	if viewers.Access("") {
		t.Fatal("anonymous code-mode access")
	}
	if _, err := viewers.Issue(1); err != nil {
		t.Fatal(err)
	}
	offer := viewers.Snapshot().Invitation
	if offer == nil {
		t.Fatal("missing offer")
	}
	first, err := viewers.Redeem(offer.Code)
	if err != nil {
		t.Fatal(err)
	}
	second, err := viewers.Redeem(offer.Pin)
	if err != nil {
		t.Fatal(err)
	}
	if first.ID == second.ID {
		t.Fatal("viewer sessions are not distinct")
	}
	if !viewers.Access(first.ID) || !viewers.Access(second.ID) {
		t.Fatal("redeemed viewer lost access")
	}
	if err := viewers.Revoke(2, false); err != nil {
		t.Fatal(err)
	}
	if _, err := viewers.Redeem(offer.Code); err == nil {
		t.Fatal("revoked link still accepts new viewers")
	}
	if !viewers.Access(first.ID) || !viewers.Access(second.ID) {
		t.Fatal("link revoke implicitly disconnected existing sessions")
	}
}

func TestViewerRevokeCohortAndPublicTransition(t *testing.T) {
	viewers := NewViewers(false)
	if _, err := viewers.Issue(1); err != nil {
		t.Fatal(err)
	}
	offer := viewers.Snapshot().Invitation
	session, err := viewers.Redeem(offer.Code)
	if err != nil {
		t.Fatal(err)
	}
	if err := viewers.Revoke(2, true); err != nil {
		t.Fatal(err)
	}
	if viewers.Access(session.ID) {
		t.Fatal("explicit cohort revoke retained access")
	}
	if _, err := viewers.SetMode("open", 3); err != nil {
		t.Fatal(err)
	}
	if !viewers.Access("") {
		t.Fatal("open mode failed")
	}
	if _, err := viewers.SetMode("code", 4); err != nil {
		t.Fatal(err)
	}
	if viewers.Access("") {
		t.Fatal("anonymous public session bypassed code mode")
	}
	if _, err := viewers.SetMode("private", 5); err == nil {
		t.Fatal("legacy private mode accepted")
	}
}
