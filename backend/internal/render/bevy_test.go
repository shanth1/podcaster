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
	if !c.draw(out, scene.Resolve(2), src, 0) || out[360*width+360] != 63 || out[360*width+1000] != 190 {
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
	if c.draw(out, scene, []*frame{}, 0) || out[100*width+1000] != 38 {
		t.Fatal("expected same scene on CPU")
	}
}

func TestStrictGPUDoesNotComposeOnCPU(t *testing.T) {
	c := newCompositor(t.Context(), t.TempDir()+"/missing")
	c.gpuOnly = true
	out := make([]byte, width*height*3/2)
	if c.draw(out, scenes.DynamicGrid(1), nil, 0) || out[0] != 0 {
		t.Fatal("unexpected CPU output")
	}
}

func TestMultiSourceGrid(t *testing.T) {
	c := newCompositor(t.Context(), "")
	defer c.close()
	sources := []*frame{
		{bytes.Repeat([]byte{63}, 24), 4, 4},
		{bytes.Repeat([]byte{103}, 24), 4, 4},
		{bytes.Repeat([]byte{143}, 24), 4, 4},
		{bytes.Repeat([]byte{183}, 24), 4, 4},
	}
	out := make([]byte, width*height*3/2)
	if !c.draw(out, scenes.DynamicGrid(len(sources)), sources, 0) {
		t.Fatal("ordinary CPU layout reported fallback")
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
			if !c.draw(out, scene.Resolve(2), src, 0) {
				b.Fatal("GPU unavailable")
			}
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				if !c.draw(out, scene.Resolve(2), src, i) {
					b.Fatal("GPU failed")
				}
			}
		})
	}
}

func TestBevyMultiSource(t *testing.T) {
	c, _, out := bevyFixture(t)
	frames := make([]*frame, scenes.MaxSources)
	for i := range frames {
		side := 6
		if i%2 == 1 {
			side = 720
		}
		frames[i] = &frame{bytes.Repeat([]byte{byte(40 + i)}, side*side*3/2), side, side}
	}
	layout := scenes.DynamicGrid(len(frames))
	layout.Effect = "sepia"
	if !c.draw(out, layout, frames, 0) || out[width*height] != 106 || out[len(out)-1] != 148 {
		t.Fatal("GPU effect failed")
	}
	for i, p := range layout.Panels {
		if out[(p.Y+4)*width+p.X+4] != byte(40+i) {
			t.Fatalf("missing source %d", i)
		}
	}
}

func BenchmarkBevyGrid18(b *testing.B) {
	c, _, out := bevyFixture(b)
	frames := make([]*frame, scenes.MaxSources)
	for i := range frames {
		frames[i] = &frame{bytes.Repeat([]byte{byte(40 + i)}, width*height*3/2), width, height}
	}
	layout := scenes.DynamicGrid(len(frames))
	if !c.draw(out, layout, frames, 0) {
		b.Fatal("GPU unavailable")
	}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if !c.draw(out, layout, frames, i) {
			b.Fatal("GPU failed")
		}
	}
}

func TestGPUOnlySceneCannotFallBack(t *testing.T) {
	c := newCompositor(t.Context(), "")
	defer c.close()
	scene := scenes.DynamicGrid(1)
	scene.GPUOnly = true
	if c.draw(make([]byte, width*height*3/2), scene, nil, 0) {
		t.Fatal("GPU-only scene drawn on CPU")
	}
}
