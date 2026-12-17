package render

import (
	"context"
	"encoding/binary"
	"errors"
	"math"
	"strings"
	"sync"
	"time"

	lksdk "github.com/livekit/server-sdk-go/v2"
	"github.com/pion/webrtc/v4"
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

type inputs [2]source

func (in *inputs) callbacks(ctx context.Context, cancel context.CancelFunc) *lksdk.RoomCallback {
	cb := lksdk.NewRoomCallback()
	cb.OnDisconnected = cancel
	cb.OnTrackSubscribed = func(t *webrtc.TrackRemote, _ *lksdk.RemoteTrackPublication, p *lksdk.RemoteParticipant) {
		var s *source
		switch p.Identity() {
		case "host":
			s = &in[0]
		case "guest":
			s = &in[1]
		default:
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
		for i := range in {
			s := &in[i]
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
	}
	return cb
}

func (in *inputs) wait(ctx context.Context) error {
	deadline := time.NewTimer(9 * time.Second)
	defer deadline.Stop()
	tick := time.NewTicker(40 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-deadline.C:
			return errors.New("host media missing")
		case <-tick.C:
			s := &in[0]
			s.mu.Lock()
			ok := s.picture != nil || !s.lastAudio.IsZero()
			s.mu.Unlock()
			if ok {
				return nil
			}
		}
	}
}

func (in *inputs) snapshot(pcm []byte, levels [2]int32) ([2]*frame, bool) {
	var pictures [2]*frame
	var acc [samples]float64
	active := false
	for i := range in {
		s := &in[i]
		s.mu.Lock()
		if time.Since(s.lastFrame) < 2*time.Second {
			pictures[i] = s.picture
		}
		active = active || pictures[i] != nil || time.Since(s.lastAudio) < 3*time.Second
		// A quadratic perceptual curve keeps 100% at unity, gives 200%
		// +12 dB (4x amplitude), and makes low slider positions useful.
		gain := math.Pow(float64(levels[i])/100, 2)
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
