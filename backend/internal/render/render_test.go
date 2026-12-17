package render

import (
	"bytes"
	"encoding/binary"
	"testing"

	"github.com/shanth1/podcaster/station/internal/scenes"
)

func TestScenes(t *testing.T) {
	a, b := &frame{bytes.Repeat([]byte{63}, 24), 4, 4}, &frame{bytes.Repeat([]byte{198}, 24), 4, 4}
	data := make([]byte, width*height*3/2)
	for _, s := range scenes.Catalog {
		t.Run(s.ID, func(t *testing.T) {
			paint(data, s, [2]*frame{a, b}, 0)
			luma := data[:width*height]
			if !bytes.Contains(luma, []byte{63}) || !bytes.Contains(luma, []byte{198}) {
				t.Fatal("missing source")
			}
			before := bytes.Clone(luma)
			paint(data, s, [2]*frame{a, b}, 40)
			if s.ID == "cube" && bytes.Equal(before, luma) {
				t.Fatal("cube did not move")
			}
			paint(data, s, [2]*frame{nil, b}, 60)
			if bytes.Contains(luma, []byte{63}) {
				t.Fatal("stale picture")
			}
		})
	}
}

func TestProgramLevels(t *testing.T) {
	var in inputs
	block := make([]byte, samples*2)
	for _, c := range []struct {
		host, guest int32
		want        int16
	}{{0, 0, 0}, {100, 0, 5000}, {0, 100, 2000}, {50, 0, 1250}, {200, 0, 20000}, {50, 200, 9250}} {
		for range samples {
			in[0].samples = append(in[0].samples, 5000)
			in[1].samples = append(in[1].samples, 2000)
		}
		in.snapshot(block, [2]int32{c.host, c.guest})
		if have := int16(binary.LittleEndian.Uint16(block[len(block)-2:])); have != c.want {
			t.Fatalf("have %d want %d", have, c.want)
		}
	}
}

func TestProgramPeaksDoNotWrap(t *testing.T) {
	for _, sign := range []int16{-1, 1} {
		var in inputs
		for i := range in {
			in[i].samples = make([]int16, samples)
			for j := range in[i].samples {
				in[i].samples[j] = sign * 32000
			}
		}
		out := make([]byte, 2*samples)
		in.snapshot(out, [2]int32{200, 200})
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
				paint(out, scene, [2]*frame{a, v}, i)
			}
		})
	}
}
