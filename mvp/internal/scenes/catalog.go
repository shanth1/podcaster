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

type Panel struct {
	Source, X, Y, Width, Height int
	Cube                        bool
}

type Scene struct {
	ID      string  `json:"id"`
	Name    string  `json:"name"`
	English string  `json:"en"`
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
		if err != nil || dec.Decode(&s) != nil || s.Name == "" || s.English == "" || len(s.Panels) == 0 || len(s.Panels) > 8 {
			panic("invalid scene " + d.Name())
		}
		s.ID = d.Name()
		for _, p := range s.Panels {
			if p.Source < 0 || p.Source > 1 || p.X < 0 || p.Y < 0 || p.Width < 2 || p.Height < 2 || p.Width > 1280 || p.Height > 720 || p.X > 1280-p.Width || p.Y > 720-p.Height || (p.X|p.Y|p.Width|p.Height)%2 != 0 {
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
