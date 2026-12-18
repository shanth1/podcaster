package render

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"testing"
	"time"

	"github.com/pion/webrtc/v4"
	"github.com/shanth1/podcaster/station/internal/scenes"
	"github.com/shanth1/podcaster/station/internal/wire"
)

func TestScenes(t *testing.T) {
	a, b := &frame{bytes.Repeat([]byte{63}, 24), 4, 4}, &frame{bytes.Repeat([]byte{198}, 24), 4, 4}
	data := make([]byte, width*height*3/2)
	for _, s := range scenes.Catalog {
		t.Run(s.ID, func(t *testing.T) {
			paint(data, s, []*frame{a, b}, 0)
			luma := data[:width*height]
			if !bytes.Contains(luma, []byte{63}) || !bytes.Contains(luma, []byte{198}) {
				t.Fatal("missing source")
			}
			before := bytes.Clone(luma)
			paint(data, s, []*frame{a, b}, 40)
			if s.ID == "cube" && bytes.Equal(before, luma) {
				t.Fatal("cube did not move")
			}
			paint(data, s, []*frame{nil, b}, 60)
			if bytes.Contains(luma, []byte{63}) {
				t.Fatal("stale picture")
			}
		})
	}
}

func TestDynamicGridPaintsEverySource(t *testing.T) {
	for _, count := range []int{3, 5, 9, 16} {
		t.Run(fmt.Sprintf("participants=%d", count), func(t *testing.T) {
			frames := make([]*frame, count)
			for i := range frames {
				frames[i] = &frame{bytes.Repeat([]byte{byte(40 + i*10)}, 24), 4, 4}
			}
			data := make([]byte, width*height*3/2)
			layout := scenes.DynamicGrid(count)
			paint(data, layout, frames, 0)
			luma := data[:width*height]
			for i := range frames {
				if !bytes.Contains(luma, []byte{byte(40 + i*10)}) {
					t.Fatalf("source %d missing from grid", i)
				}
			}
		})
	}
}

func TestParticipantOrderAndIdentity(t *testing.T) {
	var in inputs
	host := in.participant("host")
	a := in.participant("guest-a")
	z := in.participant("guest-z")
	if host == nil || a == nil || z == nil || in.participant("host") != host {
		t.Fatal("valid dynamic sources were not retained")
	}
	if in.participant("guest") != nil || in.participant("guest-") != nil || in.participant("other") != nil {
		t.Fatal("invalid or legacy identity accepted")
	}
	host.picture = &frame{pixels: []byte{10}}
	a.picture = &frame{pixels: []byte{20}}
	z.picture = &frame{pixels: []byte{30}}
	now := time.Now()
	host.lastFrame, a.lastFrame, z.lastFrame = now, now, now
	pictures, _ := in.snapshot(make([]byte, samples*2), []*wire.ParticipantLevel{
		{Identity: "guest-z", Gain: 100},
		{Identity: "host", Gain: 100},
		{Identity: "guest-a", Gain: 100},
	})
	if len(pictures) != 3 || pictures[0] != host.picture || pictures[1] != a.picture || pictures[2] != z.picture {
		t.Fatal("sources are not ordered host first, then by identity")
	}
}

func TestTrackRemovalIsAddressed(t *testing.T) {
	var in inputs
	host, guest := in.participant("host"), in.participant("guest-a")
	oldCam, newCam, hostMic, guestCam := &webrtc.TrackRemote{}, &webrtc.TrackRemote{}, &webrtc.TrackRemote{}, &webrtc.TrackRemote{}
	host.cam, host.mic, guest.cam = oldCam, hostMic, guestCam
	in.removeTrack("guest-a", oldCam)
	if guest.cam != guestCam || host.cam != oldCam {
		t.Fatal("unsubscribe cleared the wrong participant or track")
	}
	in.removeTrack("guest-a", guestCam)
	if guest.cam != nil || host.cam != oldCam {
		t.Fatal("guest unsubscribe cleared the wrong participant")
	}
	in.removeTrack("host", oldCam)
	if host.cam != nil || host.mic != hostMic || guest.cam != nil {
		t.Fatal("video unsubscribe cleared another track")
	}
	host.cam = newCam
	in.removeTrack("host", oldCam)
	if host.cam != newCam {
		t.Fatal("stale unsubscribe cleared a replacement track")
	}
	in.removeTrack("host", hostMic)
	if host.mic != nil || host.cam != newCam {
		t.Fatal("audio unsubscribe cleared another track")
	}
}

func TestProgramLevels(t *testing.T) {
	block := make([]byte, samples*2)
	for _, c := range []struct {
		host, guest int32
		want        int16
	}{{0, 0, 0}, {100, 0, 5000}, {0, 100, 2000}, {50, 0, 1250}, {200, 0, 20000}, {50, 200, 9250}} {
		var in inputs
		host, guest := in.participant("host"), in.participant("guest-a")
		for range samples {
			host.samples = append(host.samples, 5000)
			guest.samples = append(guest.samples, 2000)
		}
		in.snapshot(block, []*wire.ParticipantLevel{{Identity: "host", Gain: c.host}, {Identity: "guest-a", Gain: c.guest}})
		if have := int16(binary.LittleEndian.Uint16(block[len(block)-2:])); have != c.want {
			t.Fatalf("have %d want %d", have, c.want)
		}
	}
}

func TestProgramMixesAllParticipants(t *testing.T) {
	var in inputs
	values := map[string]int16{"host": 5000, "guest-a": 2000, "guest-b": -1000, "guest-c": 500}
	gains := map[string]int32{"host": 100, "guest-a": 50, "guest-b": 200, "guest-c": 100}
	levels := make([]*wire.ParticipantLevel, 0, len(values))
	for identity, value := range values {
		s := in.participant(identity)
		for range samples {
			s.samples = append(s.samples, value)
		}
		levels = append(levels, &wire.ParticipantLevel{Identity: identity, Gain: gains[identity]})
	}
	block := make([]byte, samples*2)
	in.snapshot(block, levels)
	if have := int16(binary.LittleEndian.Uint16(block[len(block)-2:])); have != 2000 {
		t.Fatalf("four-participant mix = %d, want 2000", have)
	}
	for identity := range values {
		if len(in.sources[identity].samples) != 0 {
			t.Fatal("participant audio was not consumed", identity)
		}
	}
}

func TestProgramPeaksDoNotWrap(t *testing.T) {
	for _, sign := range []int16{-1, 1} {
		var in inputs
		levels := []*wire.ParticipantLevel{{Identity: "host", Gain: 200}}
		for i := 1; i < 16; i++ {
			levels = append(levels, &wire.ParticipantLevel{Identity: fmt.Sprintf("guest-%02d", i), Gain: 200})
		}
		for _, level := range levels {
			s := in.participant(level.Identity)
			s.samples = make([]int16, samples)
			for j := range s.samples {
				s.samples[j] = sign * 32000
			}
		}
		out := make([]byte, 2*samples)
		in.snapshot(out, levels)
		peak := int16(binary.LittleEndian.Uint16(out[len(out)-2:])) * sign
		if peak < 26000 || peak > 32000 {
			t.Fatalf("invalid peak %d", peak)
		}
	}
}

func BenchmarkCompose(b *testing.B) {
	a := &frame{bytes.Repeat([]byte{63}, width*height*3/2), width, height}
	v := &frame{bytes.Repeat([]byte{190}, width*height*3/2), width, height}
	out := make([]byte, width*height*3/2)
	for _, scene := range scenes.Catalog {
		b.Run(scene.ID, func(b *testing.B) {
			for i := 0; i < b.N; i++ {
				paint(out, scene, []*frame{a, v}, i)
			}
		})
	}
}
