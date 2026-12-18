package render

import (
	"context"
	"encoding/binary"
	"errors"
	"math"
	"sort"
	"strings"
	"sync"
	"time"

	lksdk "github.com/livekit/server-sdk-go/v2"
	"github.com/pion/webrtc/v4"
	"github.com/shanth1/podcaster/station/internal/wire"
)

const samples = 48000 / fps

type source struct {
	mu                   sync.Mutex
	cam, mic             *webrtc.TrackRemote
	lastFrame, lastAudio time.Time
	samples              []int16
	picture              *frame
	gain                 float64
}

type inputs struct {
	mu      sync.RWMutex
	sources map[string]*source
}

func validIdentity(identity string) bool {
	return identity == "host" || strings.HasPrefix(identity, "guest-") && len(identity) > len("guest-")
}

func (in *inputs) participant(identity string) *source {
	if !validIdentity(identity) {
		return nil
	}
	in.mu.Lock()
	defer in.mu.Unlock()
	if in.sources == nil {
		in.sources = make(map[string]*source)
	}
	if in.sources[identity] == nil {
		in.sources[identity] = &source{}
	}
	return in.sources[identity]
}

func (in *inputs) callbacks(ctx context.Context, cancel context.CancelFunc) *lksdk.RoomCallback {
	cb := lksdk.NewRoomCallback()
	cb.OnDisconnected = cancel
	cb.OnTrackSubscribed = func(t *webrtc.TrackRemote, _ *lksdk.RemoteTrackPublication, p *lksdk.RemoteParticipant) {
		s := in.participant(p.Identity())
		if s == nil {
			return
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		switch strings.ToLower(t.Codec().MimeType) {
		case "video/vp8":
			s.cam = t
			s.picture = nil
			go video(ctx, t, s)
		case "audio/opus":
			s.mic = t
			s.samples = nil
			go audio(ctx, t, s)
		}
	}
	cb.OnTrackUnsubscribed = func(t *webrtc.TrackRemote, _ *lksdk.RemoteTrackPublication, p *lksdk.RemoteParticipant) {
		in.removeTrack(p.Identity(), t)
	}
	return cb
}

func (in *inputs) removeTrack(identity string, t *webrtc.TrackRemote) {
	in.mu.RLock()
	s := in.sources[identity]
	in.mu.RUnlock()
	if s == nil {
		return
	}
	s.mu.Lock()
	if s.cam == t {
		s.cam = nil
		s.picture = nil
	}
	if s.mic == t {
		s.mic = nil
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
			if ok {
				return nil
			}
		}
	}
}

func (in *inputs) snapshot(pcm []byte, levels []*wire.ParticipantLevel) ([]*frame, bool) {
	type participant struct {
		identity string
		gain     int32
		source   *source
	}
	in.mu.RLock()
	byIdentity := make(map[string]participant, len(levels)+1)
	byIdentity["host"] = participant{identity: "host", gain: 100, source: in.sources["host"]}
	for _, level := range levels {
		if level != nil && validIdentity(level.Identity) {
			byIdentity[level.Identity] = participant{identity: level.Identity, gain: level.Gain, source: in.sources[level.Identity]}
		}
	}
	ordered := make([]participant, 0, len(byIdentity))
	for _, p := range byIdentity {
		ordered = append(ordered, p)
	}
	in.mu.RUnlock()
	sort.Slice(ordered, func(i, j int) bool {
		if ordered[i].identity == "host" {
			return true
		}
		if ordered[j].identity == "host" {
			return false
		}
		return ordered[i].identity < ordered[j].identity
	})

	pictures := make([]*frame, len(ordered))
	var acc [samples]float64
	active := false
	for i, p := range ordered {
		s := p.source
		if s == nil {
			continue
		}
		s.mu.Lock()
		if time.Since(s.lastFrame) < 2*time.Second {
			pictures[i] = s.picture
		}
		active = active || pictures[i] != nil || time.Since(s.lastAudio) < 3*time.Second
		// A quadratic perceptual curve keeps 100% at unity, gives 200%
		// +12 dB (4x amplitude), and makes low slider positions useful.
		gain := math.Pow(float64(p.gain)/100, 2)
		n := min(samples, len(s.samples))
		for j, v := range s.samples[:n] {
			factor := min(1, float64(j)/240)
			acc[j] += float64(v) * (s.gain + (gain-s.gain)*factor)
		}
		s.gain = gain
		s.samples = s.samples[n:]
		s.mu.Unlock()
	}
	for i, v := range acc {
		if math.Abs(v) > 26000 {
			v = math.Copysign(26000+6000*math.Tanh((math.Abs(v)-26000)/6000), v)
		}
		binary.LittleEndian.PutUint16(pcm[2*i:], uint16(int16(v)))
	}
	return pictures, active
}
