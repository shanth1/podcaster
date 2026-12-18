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
