package scenes

import (
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"path"
	"regexp"
	"strings"
)

//go:embed */scene.json
var files embed.FS

type Scene struct {
	ID     string `json:"id"`
	Schema int    `json:"schema"`
	Name   string `json:"name"`
	Color  string `json:"color"`
}

func Load() ([]Scene, error) { return discover(files) }

var idPattern = regexp.MustCompile("^[a-z][a-z0-9-]{0,31}$")
var colorPattern = regexp.MustCompile("^#[0-9a-fA-F]{6}$")

func discover(fsys fs.FS) ([]Scene, error) {
	paths, err := fs.Glob(fsys, "*/scene.json")
	if err != nil {
		return nil, err
	}
	if len(paths) == 0 {
		return nil, fmt.Errorf("empty scene catalog")
	}
	var result []Scene
	for _, filename := range paths {
		data, err := fs.ReadFile(fsys, filename)
		if err != nil {
			return nil, err
		}
		var scene Scene
		if err := json.Unmarshal(data, &scene); err != nil {
			return nil, fmt.Errorf("%s: %w", filename, err)
		}
		if scene.ID != path.Dir(filename) || !idPattern.MatchString(scene.ID) || scene.Schema != 1 ||
			strings.TrimSpace(scene.Name) == "" || !colorPattern.MatchString(scene.Color) {
			return nil, fmt.Errorf("%s: invalid scene manifest", filename)
		}
		result = append(result, scene)
	}
	return result, nil
}
