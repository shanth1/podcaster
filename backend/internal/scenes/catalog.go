package scenes

import (
	"embed"
	"encoding/json"
	"fmt"
	"path"
	"slices"
	"strings"
)

//go:embed */scene.json
var files embed.FS

const MaxSources = 18

type Panel struct {
	Source, X, Y, Width, Height int
	Cube                        bool
}

type Scene struct {
	ID      string  `json:"id"`
	Name    string  `json:"name"`
	English string  `json:"en"`
	Layout  string  `json:"layout,omitempty"`
	GPUOnly bool    `json:"gpuOnly,omitempty"`
	Effect  string  `json:"-"`
	Panels  []Panel `json:"panels"`
}

var Catalog = load()

func load() []Scene {
	dirs, _ := files.ReadDir(".")
	var out []Scene
	for _, d := range dirs {
		data, err := files.ReadFile(path.Join(d.Name(), "scene.json"))
		var s Scene
		dec := json.NewDecoder(strings.NewReader(string(data)))
		dec.DisallowUnknownFields()
		if err != nil || dec.Decode(&s) != nil || s.Name == "" || s.English == "" || !s.validLayout() {
			panic("invalid scene " + d.Name())
		}
		s.ID = d.Name()
		for _, p := range s.Panels {
			if p.Source < 0 || p.Source >= MaxSources || p.X < 0 || p.Y < 0 || p.Width < 2 || p.Height < 2 || p.Width > 1280 || p.Height > 720 || p.X > 1280-p.Width || p.Y > 720-p.Height || (p.X|p.Y|p.Width|p.Height)%2 != 0 {
				panic(fmt.Sprintf("invalid panel in %s", s.ID))
			}
		}
		out = append(out, s)
	}
	slices.SortFunc(out, func(a, b Scene) int { return strings.Compare(a.ID, b.ID) })
	return out
}

func Find(id string) (Scene, bool) {
	for _, s := range Catalog {
		if s.ID == id {
			return s, true
		}
	}
	return Scene{}, false
}

func (s Scene) validLayout() bool {
	switch s.Layout {
	case "":
		return len(s.Panels) > 0 && len(s.Panels) <= MaxSources
	case "grid", "side", "bottom":
		return len(s.Panels) == 0
	default:
		return false
	}
}

// Resolve is shared by the desk diagrams and both compositors. Static scenes
// intentionally show only the numbered slots defined in their manifest.
func (s Scene) Resolve(count int) Scene {
	if s.Layout == "" {
		return s
	}
	count = max(1, min(count, MaxSources))
	if count == 1 || s.Layout == "grid" {
		s.Panels = DynamicGrid(count).Panels
		return s
	}
	rest := count - 1
	if s.Layout == "side" {
		columns := (rest + 3) / 4
		w := max(640, 1280-320*columns)
		s.Panels = []Panel{{Width: w, Height: 720}}
		return s.tiles(rest, columns, w, 0, 1280-w, 720)
	}
	rows := (rest + 5) / 6
	h := 720 - min(360, 180*rows)
	s.Panels = []Panel{{Width: 1280, Height: h}}
	return s.tiles(rest, (rest+rows-1)/rows, 0, h, 1280, 720-h)
}

func DynamicGrid(count int) Scene {
	if count <= 0 {
		return Scene{}
	}
	columns := 1
	for columns*columns < count {
		columns++
	}
	return Scene{}.tiles(count, columns, 0, 0, 1280, 720)
}

// Center the last row, snapping every boundary to the I420 chroma grid.
func (s Scene) tiles(count, cols, x, y, w, h int) Scene {
	rows := (count + cols - 1) / cols
	for i := range count {
		row, col := i/cols, i%cols
		offset := (cols - min(cols, count-row*cols)) * w / (2 * cols)
		left, right := (offset+col*w/cols)&^1, (offset+(col+1)*w/cols)&^1
		top, bottom := (row*h/rows)&^1, ((row+1)*h/rows)&^1
		s.Panels = append(s.Panels, Panel{Source: len(s.Panels), X: x + left, Y: y + top, Width: right - left, Height: bottom - top})
	}
	return s
}
