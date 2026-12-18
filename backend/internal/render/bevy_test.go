package render

import (
	"bytes"
	"os"
	"testing"

	"github.com/shanth1/podcaster/station/internal/scenes"
)

func bevyFixture(t testing.TB) (*compositor, []*frame, []byte) {
	t.Helper()
	path := os.Getenv("BEVY_RENDERER")
	if path == "" {
		t.Skip("set BEVY_RENDERER to run GPU tests")
	}
	c := newCompositor(t.Context(), path)
	t.Cleanup(c.close)
	src := []*frame{{bytes.Repeat([]byte{63}, width*height*3/2), width, height}, {bytes.Repeat([]byte{190}, width*height*3/2), width, height}}
	return c, src, make([]byte, width*height*3/2)
}

func TestBevyFrames(t *testing.T) {
	c, src, out := bevyFixture(t)
	scene, _ := scenes.Find("cube")
	if !c.draw(out, scene, src, 0) || out[360*width+360] != 63 || out[360*width+1000] != 190 {
		t.Fatal("missing cube or guest")
	}
	scene, _ = scenes.Find("grid")
	src[1] = nil
	if !c.draw(out, scene, src, 1) || out[0] != 63 || out[width-1] != 54 || out[width*height] != 63 || out[len(out)-1] != 128 {
		t.Fatal("stale guest or invalid I420 output")
	}
	c.cancel()
	if c.draw(out, scene, src, 2) || out[width-1] != 38 {
		t.Fatal("renderer loss did not activate CPU grid")
	}
}

func TestBevyStartFailure(t *testing.T) {
	c := newCompositor(t.Context(), t.TempDir()+"/missing")
	defer c.close()
	scene, _ := scenes.Find("cube")
	out := make([]byte, width*height*3/2)
	if c.draw(out, scene, []*frame{}, 0) || out[0] != 38 {
		t.Fatal("expected CPU grid")
	}
}

func TestMoreThanTwoSourcesUseDynamicCPUGrid(t *testing.T) {
	c := newCompositor(t.Context(), "")
	defer c.close()
	sources := []*frame{
		{bytes.Repeat([]byte{63}, 24), 4, 4},
		{bytes.Repeat([]byte{103}, 24), 4, 4},
		{bytes.Repeat([]byte{143}, 24), 4, 4},
		{bytes.Repeat([]byte{183}, 24), 4, 4},
	}
	out := make([]byte, width*height*3/2)
	if c.draw(out, scenes.Scene{}, sources, 0) {
		t.Fatal("multi-participant CPU fallback was not reported")
	}
	for i, source := range sources {
		if !bytes.Contains(out[:width*height], source.pixels[:1]) {
			t.Fatal("source missing from dynamic CPU grid", i)
		}
	}
}

func BenchmarkBevy(b *testing.B) {
	for _, scene := range scenes.Catalog {
		b.Run(scene.ID, func(b *testing.B) {
			c, src, out := bevyFixture(b)
			if !c.draw(out, scene, src, 0) {
				b.Fatal("GPU unavailable")
			}
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				if !c.draw(out, scene, src, i) {
					b.Fatal("GPU failed")
				}
			}
		})
	}
}
