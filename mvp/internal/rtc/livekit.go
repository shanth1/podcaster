package rtc

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/livekit/protocol/auth"
	"github.com/livekit/protocol/livekit"
	"github.com/twitchtv/twirp"
)

type Bridge struct {
	key, secret string
	rooms       livekit.RoomService
}

func New(url, key, secret string) *Bridge {
	return &Bridge{key, secret, livekit.NewRoomServiceProtobufClient(url, &http.Client{Timeout: 3 * time.Second})}
}

func (b *Bridge) CloseCall(call string) error {
	name := "call-" + call
	grant := &auth.VideoGrant{Room: name, RoomCreate: true}
	jwt, err := auth.NewAccessToken(b.key, b.secret).SetVideoGrant(grant).SetValidFor(time.Minute).ToJWT()
	if err != nil {
		return err
	}
	ctx, err := twirp.WithHTTPRequestHeaders(context.Background(), http.Header{"Authorization": []string{"Bearer " + jwt}})
	if err != nil {
		return err
	}
	_, err = b.rooms.DeleteRoom(ctx, &livekit.DeleteRoomRequest{Room: name})
	var rpcErr twirp.Error
	if errors.As(err, &rpcErr) && rpcErr.Code() == twirp.NotFound {
		return nil
	}
	return err
}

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
