package rtc

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/livekit/protocol/auth"
	"github.com/livekit/protocol/livekit"
	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/twitchtv/twirp"
)

type Bridge struct {
	key, secret string
	rooms       livekit.RoomService
}

func New(url, key, secret string) *Bridge {
	return &Bridge{key: key, secret: secret, rooms: livekit.NewRoomServiceProtobufClient(url, &http.Client{Timeout: 3 * time.Second})}
}

func roomName(id string) string { return "program-" + id }

func (b *Bridge) Token(run, role string) (string, error) {
	identity := role
	publish := role == "host" || role == "guest"
	if role == "viewer" {
		identity += "-" + rand.Text()
	} else if !publish {
		return "", errors.New("unknown role")
	}
	grant := &auth.VideoGrant{Room: roomName(run), RoomJoin: true}
	grant.SetCanSubscribe(true)
	grant.SetCanPublish(publish)
	grant.SetCanPublishData(false)
	if publish {
		grant.SetCanPublishSources([]livekit.TrackSource{livekit.TrackSource_CAMERA, livekit.TrackSource_MICROPHONE})
	}
	return auth.NewAccessToken(b.key, b.secret).SetIdentity(identity).SetVideoGrant(grant).SetValidFor(2 * time.Minute).ToJWT()
}

func (b *Bridge) admin(ctx context.Context, name string) (context.Context, error) {
	grant := &auth.VideoGrant{Room: name, RoomAdmin: true, RoomCreate: true}
	token, err := auth.NewAccessToken(b.key, b.secret).SetVideoGrant(grant).SetValidFor(time.Minute).ToJWT()
	if err != nil {
		return nil, err
	}
	return twirp.WithHTTPRequestHeaders(ctx, http.Header{"Authorization": []string{"Bearer " + token}})
}

func (b *Bridge) publishing(ctx context.Context, name string) (bool, error) {
	ctx, err := b.admin(ctx, name)
	if err != nil {
		return false, err
	}
	resp, err := b.rooms.ListParticipants(ctx, &livekit.ListParticipantsRequest{Room: name})
	if err != nil {
		return false, err
	}
	for _, p := range resp.Participants {
		if p.Identity != "host" || p.State != livekit.ParticipantInfo_ACTIVE {
			continue
		}
		for _, track := range p.Tracks {
			if track.Source == livekit.TrackSource_CAMERA || track.Source == livekit.TrackSource_MICROPHONE {
				return true, nil
			}
		}
	}
	return false, nil
}

func (b *Bridge) remove(name string) {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	ctx, err := b.admin(ctx, name)
	if err == nil {
		_, err = b.rooms.DeleteRoom(ctx, &livekit.DeleteRoomRequest{Room: name})
	}
	var rpcErr twirp.Error
	if err != nil && (!errors.As(err, &rpcErr) || rpcErr.Code() != twirp.NotFound) {
		log.Printf("close LiveKit room %s: %v", name, err)
	}
}

// A run gets a fresh SFU room. Only the host can bring it on air.
func (b *Bridge) Run(ctx context.Context, job broadcast.Job, ready func()) error {
	name := roomName(job.RunID)
	defer b.remove(name)
	tick := time.NewTicker(750 * time.Millisecond)
	defer tick.Stop()
	deadline := time.Now().Add(35 * time.Second)
	started := false
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-tick.C:
			ok, err := b.publishing(ctx, name)
			if ok {
				if !started {
					ready()
					started = true
				}
				deadline = time.Now().Add(15 * time.Second)
			} else if time.Now().After(deadline) {
				log.Printf("no active publisher for %s (last room query: %v)", name, err)
				return fmt.Errorf("publisher absent in %s", name)
			}
		}
	}
}
