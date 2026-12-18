package scenes

import (
	"strconv"
	"testing"
)

func TestDynamicGridGeometry(t *testing.T) {
	for _, count := range []int{3, 4, 5, 7, 9, 16} {
		t.Run(strconv.Itoa(count), func(t *testing.T) {
			scene := DynamicGrid(count)
			if len(scene.Panels) != count {
				t.Fatalf("got %d panels for %d participants", len(scene.Panels), count)
			}
			for i, panel := range scene.Panels {
				if panel.Source != i {
					t.Fatalf("panel %d uses source %d", i, panel.Source)
				}
				if panel.X < 0 || panel.Y < 0 || panel.Width < 2 || panel.Height < 2 || panel.X+panel.Width > 1280 || panel.Y+panel.Height > 720 {
					t.Fatalf("panel outside output bounds: %+v", panel)
				}
				if (panel.X|panel.Y|panel.Width|panel.Height)%2 != 0 {
					t.Fatalf("panel is incompatible with I420: %+v", panel)
				}
			}
		})
	}
}

func TestDynamicGridEmpty(t *testing.T) {
	if scene := DynamicGrid(0); len(scene.Panels) != 0 {
		t.Fatal("empty grid has panels")
	}
}

func TestAdaptiveLayouts(t *testing.T) {
	for _, scene := range Catalog {
		if scene.Layout == "" {
			continue
		}
		for n := 1; n <= MaxSources; n++ {
			panels := scene.Resolve(n).Panels
			if len(panels) != n {
				t.Fatal(scene.ID, n)
			}
			for i, p := range panels {
				if p.Source != i || p.X < 0 || p.Y < 0 || p.Width < 2 || p.Height < 2 || p.X+p.Width > 1280 || p.Y+p.Height > 720 || (p.X|p.Y|p.Width|p.Height)%2 != 0 {
					t.Fatal(scene.ID, n, p)
				}
				for _, q := range panels[:i] {
					if p.X < q.X+q.Width && p.X+p.Width > q.X && p.Y < q.Y+q.Height && p.Y+p.Height > q.Y {
						t.Fatal("overlap", scene.ID, n, p, q)
					}
				}
			}
		}
	}
}
