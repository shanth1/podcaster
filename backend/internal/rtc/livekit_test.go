package rtc

import (
	"crypto/rand"
	"testing"

	"github.com/livekit/protocol/auth"
)

func TestRoleGrants(t *testing.T) {
	secret := rand.Text() + rand.Text()
	b := New("http://localhost", "station", secret)
	for _, test := range []struct{ identity, role string }{{"renderer", "renderer"}, {"host", "host"}, {"guest-member-a", "guest"}, {"guest-member-b", "guest"}} {
		t.Run(test.identity, func(t *testing.T) {
			raw, err := b.Token("abc", test.identity, test.role)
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
			if g.Room != "call-abc" || !g.RoomJoin || g.RoomAdmin || g.RoomCreate || !*g.CanSubscribe || *g.CanPublishData {
				t.Fatal("unexpected room permissions")
			}
			if test.role == "renderer" {
				if *g.CanPublish || len(g.CanPublishSources) != 0 || grants.Identity != "renderer" {
					t.Fatal("unexpected renderer grant")
				}
			} else if !*g.CanPublish || len(g.CanPublishSources) != 4 || g.CanPublishSources[3] != "screen_share_audio" || g.CanPublishSources[2] != "screen_share" || grants.Identity != test.identity {
				t.Fatal("invalid speaker grant")
			}
		})
	}
	for _, test := range []struct{ identity, role string }{{"viewer", "viewer"}, {"guest", "guest"}, {"other", "host"}, {"host", "renderer"}} {
		if _, err := b.Token("abc", test.identity, test.role); err == nil {
			t.Fatalf("accepted invalid identity %q for role %q", test.identity, test.role)
		}
	}
}
