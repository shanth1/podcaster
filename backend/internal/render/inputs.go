package render

import (
	"context"
	"encoding/binary"
	"errors"
	"math"
	"strings"
	"sync"
	"time"

	"github.com/livekit/protocol/livekit"
	lksdk "github.com/livekit/server-sdk-go/v2"
	"github.com/pion/webrtc/v4"
	"github.com/shanth1/podcaster/station/internal/video"
	"github.com/shanth1/podcaster/station/internal/wire"
)

const samples = 48000 / fps

type source struct {
	mu                     sync.Mutex
	videoTrack, audioTrack *webrtc.TrackRemote
	lastFrame, lastAudio   time.Time
	samples                []int16
	picture                *frame
	gain                   float64
}

type inputs struct {
	mu      sync.RWMutex
	sources map[video.Source]*source
}

func validIdentity(identity string) bool {
	return identity == "host" || strings.HasPrefix(identity, "guest-") && len(identity) > len("guest-")
}

func (in *inputs) participant(identity string) *source {
	return in.track(video.Camera(identity))
}

func (in *inputs) track(slot video.Source) *source {
	if !validIdentity(slot.Owner) || !slot.Valid() {
		return nil
	}
	in.mu.Lock()
	defer in.mu.Unlock()
	if in.sources == nil {
		in.sources = make(map[video.Source]*source)
	}
	if in.sources[slot] == nil {
		in.sources[slot] = &source{}
	}
	return in.sources[slot]
}

func publicationSlot(owner string, source livekit.TrackSource, kind webrtc.RTPCodecType) video.Source {
	switch {
	case source == livekit.TrackSource_SCREEN_SHARE && kind == webrtc.RTPCodecTypeVideo,
		source == livekit.TrackSource_SCREEN_SHARE_AUDIO && kind == webrtc.RTPCodecTypeAudio:
		return video.Screen(owner)
	case source == livekit.TrackSource_CAMERA && kind == webrtc.RTPCodecTypeVideo,
		source == livekit.TrackSource_MICROPHONE && kind == webrtc.RTPCodecTypeAudio:
		return video.Camera(owner)
	default:
		return video.Source{}
	}
}

func (in *inputs) callbacks(ctx context.Context, cancel context.CancelFunc) *lksdk.RoomCallback {
	cb := lksdk.NewRoomCallback()
	cb.OnDisconnected = cancel
	cb.OnTrackSubscribed = func(t *webrtc.TrackRemote, pub *lksdk.RemoteTrackPublication, p *lksdk.RemoteParticipant) {
		s := in.track(publicationSlot(p.Identity(), pub.Source(), t.Kind()))
		if s == nil {
			return
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		switch strings.ToLower(t.Codec().MimeType) {
		case "video/vp8":
			s.videoTrack = t
			s.picture = nil
			go decodeVideo(ctx, t, s)
		case "audio/opus":
			s.audioTrack = t
			s.gain = 0
			s.lastAudio = time.Time{}
			s.samples = nil
			go audio(ctx, t, s)
		}
	}
	cb.OnTrackUnsubscribed = func(t *webrtc.TrackRemote, pub *lksdk.RemoteTrackPublication, p *lksdk.RemoteParticipant) {
		in.removeTrack(publicationSlot(p.Identity(), pub.Source(), t.Kind()), t)
	}
	return cb
}

func (in *inputs) removeTrack(slot video.Source, t *webrtc.TrackRemote) {
	in.mu.RLock()
	s := in.sources[slot]
	in.mu.RUnlock()
	if s == nil {
		return
	}
	s.mu.Lock()
	if s.videoTrack == t {
		s.videoTrack = nil
		s.lastFrame = time.Time{}
		s.picture = nil
	}
	if s.audioTrack == t {
		s.audioTrack = nil
		s.lastAudio = time.Time{}
		s.samples = nil
	}
	s.mu.Unlock()
}

func (in *inputs) wait(ctx context.Context) error {
	deadline := time.NewTimer(9 * time.Second)
	defer deadline.Stop()
	tick := time.NewTicker(40 * time.Millisecond)
	defer tick.Stop()
	s := in.participant("host")
	screen := in.track(video.Screen("host"))
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-deadline.C:
			return errors.New("host media missing")
		case <-tick.C:
			s.mu.Lock()
			ok := s.picture != nil || !s.lastAudio.IsZero()
			s.mu.Unlock()
			screen.mu.Lock()
			ok = ok || screen.picture != nil
			screen.mu.Unlock()
			if ok {
				return nil
			}
		}
	}
}

func (in *inputs) snapshot(pcm []byte, job *wire.Job) ([]*frame, bool) {
	in.mu.RLock()
	defer in.mu.RUnlock()
	pictures := make([]*frame, len(job.Sources))
	active := false
	for i, slot := range job.Sources {
		s := in.sources[video.Source{Owner: slot.Owner, Kind: slot.Kind}]
		screen := slot.Kind == "screen"
		if s == nil {
			continue
		}
		s.mu.Lock()
		// Static screens may stop emitting new frames until the next change.
		if screen || time.Since(s.lastFrame) < 2*time.Second {
			pictures[i] = s.picture
		}
		active = active || pictures[i] != nil
		s.mu.Unlock()
	}
	var acc [samples]float64
	for _, level := range job.Levels {
		if s := in.sources[video.Camera(level.Identity)]; s != nil {
			s.mu.Lock()
			active = active || time.Since(s.lastAudio) < 3*time.Second
			s.mixAudio(&acc, level.Gain)
			s.mu.Unlock()
		}
		if s := in.sources[video.Screen(level.Identity)]; s != nil {
			s.mu.Lock()
			// Screen audio must stop with the video even if unsubscribe
			// notifications arrive in reverse order or the job is one poll behind.
			if level.ScreenGain != nil && s.videoTrack != nil {
				s.mixAudio(&acc, *level.ScreenGain)
			} else {
				s.samples = nil
				s.gain = 0
			}
			s.mu.Unlock()
		}
	}
	for i, v := range acc {
		if math.Abs(v) > 26000 {
			v = math.Copysign(26000+6000*math.Tanh((math.Abs(v)-26000)/6000), v)
		}
		binary.LittleEndian.PutUint16(pcm[2*i:], uint16(int16(v)))
	}
	return pictures, active
}

// Caller holds s.mu. Consume even muted inputs to avoid replay on unmute.
func (s *source) mixAudio(acc *[samples]float64, percent int32) {
	// A quadratic perceptual curve keeps 100% at unity, gives 200%
	// +12 dB (4x amplitude), and makes low slider positions useful.
	gain := math.Pow(float64(percent)/100, 2)
	n := min(samples, len(s.samples))
	for j, v := range s.samples[:n] {
		factor := min(1, float64(j)/240)
		acc[j] += float64(v) * (s.gain + (gain-s.gain)*factor)
	}
	s.gain = gain
	s.samples = s.samples[n:]
}
