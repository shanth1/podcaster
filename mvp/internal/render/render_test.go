package render

import (
	"bytes"
	"encoding/binary"
	"github.com/shanth1/podcaster/station/mvp/internal/scenes"
	"testing"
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
	}{{0, 0, 0}, {100, 0, 5000}, {0, 100, 2000}, {50, 200, 6500}} {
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
