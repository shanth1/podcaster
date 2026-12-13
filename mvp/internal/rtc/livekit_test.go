package rtc

import (
	"crypto/rand"
	"strings"
	"testing"

	"github.com/livekit/protocol/auth"
)

func TestRoleGrants(t *testing.T) {
	secret := rand.Text() + rand.Text()
	b := New("http://localhost", "station", secret)
	for _, role := range []string{"viewer", "host", "guest"} {
		t.Run(role, func(t *testing.T) {
			raw, err := b.Token("abc", role)
			if err != nil {
				t.Fatal(err)
			}
			verifier, err := auth.ParseAPIToken(raw)
			if err != nil {
				t.Fatal(err)
			}
			_, grants, err := verifier.Verify(secret)
			if err != nil {
				t.Fatal(err)
			}
			g := grants.Video
			if g.Room != "program-abc" || !g.RoomJoin || g.RoomAdmin || g.RoomCreate || !*g.CanSubscribe || *g.CanPublishData {
				t.Fatal("unexpected room permissions")
			}
			if role == "viewer" {
				if *g.CanPublish || len(g.CanPublishSources) != 0 || !strings.HasPrefix(grants.Identity, "viewer-") {
					t.Fatal("unexpected viewer grant")
				}
			} else if !*g.CanPublish || len(g.CanPublishSources) != 2 || grants.Identity != role {
				t.Fatal("invalid speaker grant")
			}
		})
	}
	if _, err := b.Token("abc", "invalid"); err == nil {
		t.Fatal("accepted invalid role")
	}
}
