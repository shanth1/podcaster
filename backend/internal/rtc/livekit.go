package rtc

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/livekit/protocol/auth"
	"github.com/livekit/protocol/livekit"
	"github.com/shanth1/podcaster/station/internal/video"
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
	return b.SessionToken(call, identity, role, "")
}

func (b *Bridge) SessionToken(call, identity, role, session string) (string, error) {
	publish := role == "host" || role == "guest"
	if call == "" || identity == "" || (!publish && (role != "renderer" || identity != "renderer")) || publish && (role == "host" && identity != "host" || role == "guest" && !strings.HasPrefix(identity, "guest-")) {
		return "", errors.New("invalid call, identity or role")
	}
	grant := &auth.VideoGrant{Room: "call-" + call, RoomJoin: true}
	grant.SetCanSubscribe(true)
	grant.SetCanPublish(publish)
	grant.SetCanPublishData(false)
	if publish {
		grant.SetCanPublishSources([]livekit.TrackSource{livekit.TrackSource_CAMERA, livekit.TrackSource_MICROPHONE, livekit.TrackSource_SCREEN_SHARE, livekit.TrackSource_SCREEN_SHARE_AUDIO})
	}
	return auth.NewAccessToken(b.key, b.secret).SetIdentity(identity).SetMetadata(session).SetVideoGrant(grant).SetValidFor(2 * time.Minute).ToJWT()
}

// Publishers reports actual media presence, independently of browser tabs
// and invitation state. A microphone-only participant keeps a camera slot.
func (b *Bridge) Publishers(call string) (video.Publications, error) {
	ctx, err := b.admin(call)
	if err != nil {
		return video.Publications{}, err
	}
	list, err := b.rooms.ListParticipants(ctx, &livekit.ListParticipantsRequest{Room: "call-" + call})
	var rpcErr twirp.Error
	if errors.As(err, &rpcErr) && rpcErr.Code() == twirp.NotFound {
		return video.Publications{}, nil
	}
	if err != nil {
		return video.Publications{}, err
	}
	var present video.Publications
	for _, p := range list.Participants {
		if p.State != livekit.ParticipantInfo_ACTIVE {
			continue
		}
		for _, track := range p.Tracks {
			switch track.Source {
			case livekit.TrackSource_CAMERA, livekit.TrackSource_MICROPHONE:
				present.Slots = append(present.Slots, video.Camera(p.Identity))
			case livekit.TrackSource_SCREEN_SHARE_AUDIO:
				// Keep the mixer channel and its gain while the owner mutes it.
				present.ScreenAudio = append(present.ScreenAudio, p.Identity)
			case livekit.TrackSource_SCREEN_SHARE:
				if !track.Muted {
					present.Slots = append(present.Slots, video.Screen(p.Identity))
				}
			}
		}
	}
	return present, nil
}
