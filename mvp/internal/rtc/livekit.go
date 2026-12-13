package rtc

import (
	"errors"
	"github.com/livekit/protocol/auth"
	"github.com/livekit/protocol/livekit"
	"time"
)

type Bridge struct{ key, secret string }

func New(key, secret string) *Bridge { return &Bridge{key, secret} }

// Only speakers and the renderer enter the private call. Viewers receive HLS.
func (b *Bridge) Token(call, role string) (string, error) {
	publish := role == "host" || role == "guest"
	if call == "" || (!publish && role != "renderer") {
		return "", errors.New("invalid call or role")
	}
	grant := &auth.VideoGrant{Room: "call-" + call, RoomJoin: true}
	grant.SetCanSubscribe(true)
	grant.SetCanPublish(publish)
	grant.SetCanPublishData(false)
	if publish {
		grant.SetCanPublishSources([]livekit.TrackSource{livekit.TrackSource_CAMERA, livekit.TrackSource_MICROPHONE})
	}
	return auth.NewAccessToken(b.key, b.secret).SetIdentity(role).SetVideoGrant(grant).SetValidFor(2 * time.Minute).ToJWT()
}
