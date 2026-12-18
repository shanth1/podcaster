package rtc

import (
	"context"
	"errors"
	"net/http"
	"strings"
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

func (b *Bridge) admin(room string) (context.Context, error) {
	grant := &auth.VideoGrant{Room: "call-" + room, RoomCreate: true, RoomAdmin: true}
	jwt, err := auth.NewAccessToken(b.key, b.secret).SetVideoGrant(grant).SetValidFor(time.Minute).ToJWT()
	if err != nil {
		return nil, err
	}
	return twirp.WithHTTPRequestHeaders(context.Background(), http.Header{"Authorization": []string{"Bearer " + jwt}})
}

func (b *Bridge) CloseCall(call string) error {
	ctx, err := b.admin(call)
	if err != nil {
		return err
	}
	_, err = b.rooms.DeleteRoom(ctx, &livekit.DeleteRoomRequest{Room: "call-" + call})
	var rpcErr twirp.Error
	if errors.As(err, &rpcErr) && rpcErr.Code() == twirp.NotFound {
		return nil
	}
	return err
}

func (b *Bridge) DisconnectParticipant(call, identity string) error {
	if call == "" || identity == "" || identity == "renderer" {
		return errors.New("invalid participant")
	}
	ctx, err := b.admin(call)
	if err != nil {
		return err
	}
	_, err = b.rooms.RemoveParticipant(ctx, &livekit.RoomParticipantIdentity{Room: "call-" + call, Identity: identity})
	var rpcErr twirp.Error
	if errors.As(err, &rpcErr) && rpcErr.Code() == twirp.NotFound {
		return nil
	}
	return err
}

// Only speakers and the renderer enter the private call. Viewers receive HLS.
func (b *Bridge) Token(call, identity, role string) (string, error) {
	publish := role == "host" || role == "guest"
	if call == "" || identity == "" || (!publish && (role != "renderer" || identity != "renderer")) || publish && (role == "host" && identity != "host" || role == "guest" && !strings.HasPrefix(identity, "guest-")) {
		return "", errors.New("invalid call, identity or role")
	}
	grant := &auth.VideoGrant{Room: "call-" + call, RoomJoin: true}
	grant.SetCanSubscribe(true)
	grant.SetCanPublish(publish)
	grant.SetCanPublishData(false)
	if publish {
		grant.SetCanPublishSources([]livekit.TrackSource{livekit.TrackSource_CAMERA, livekit.TrackSource_MICROPHONE})
	}
	return auth.NewAccessToken(b.key, b.secret).SetIdentity(identity).SetVideoGrant(grant).SetValidFor(2 * time.Minute).ToJWT()
}
