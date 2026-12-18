package architecture_test

import (
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

const project = "github.com/shanth1/podcaster/station/"

func allowed(pkg, dep string) bool {
	if !strings.HasPrefix(dep, project) {
		return true
	}
	dep = strings.TrimPrefix(dep, project)
	// Shared value type only. No dependency on membership or transport.
	if dep == "internal/video" {
		return pkg == "internal/rtc" || pkg == "internal/render" || pkg == "internal/program" || pkg == "internal/studio"
	}
	switch pkg {
	case "cmd/radio":
		return dep == "internal/radio"
	case "internal/access":
		return dep == "internal/httpapi"
	case "internal/studio":
		if dep == "internal/access" || dep == "internal/notify" {
			return true
		}
		return dep == "internal/broadcast" || strings.HasPrefix(dep, "internal/broadcast/") || dep == "internal/chat" || dep == "internal/httpapi" || dep == "internal/program" || dep == "internal/scenes" || dep == "internal/auth" || dep == "internal/recording" || dep == "internal/room"
	case "internal/room":
		return dep == "internal/auth"
	case "internal/program":
		return dep == "internal/broadcast" || dep == "internal/scenes" || dep == "internal/wire" || dep == "internal/recording"
	case "internal/render":
		return dep == "internal/scenes" || dep == "internal/wire"
	}
	if pkg == "internal/station" {
		return true
	}
	if pkg == "internal/broadcast/transport" && (dep == "internal/httpapi" || dep == "media/scenes") {
		return true
	}
	if pkg == "internal/broadcast/simulator" && dep == "media/scenes" {
		return true
	}
	if pkg == "internal/chat" && dep == "internal/httpapi" {
		return true
	}
	return strings.HasPrefix(pkg, dep+"/")
}

func TestModuleBoundaries(t *testing.T) {
	for _, module := range []string{"internal/render", "internal/rtc", "internal/program", "internal/video"} {
		if allowed(module, project+"internal/room") || allowed("internal/video", project+module) {
			t.Fatal("video contract must remain independent", module)
		}
	}
	if allowed("internal/broadcast", project+"internal/chat") || allowed("internal/chat", project+"internal/broadcast") || allowed("internal/room", project+"internal/studio") || allowed("internal/room", project+"internal/program") {
		t.Fatal("forbidden dependency accepted")
	}
	for _, module := range []string{"internal/notify", "internal/notify/telegram", "internal/access", "internal/broadcast", "cmd/radio"} {
		if allowed(module, project+"internal/studio") || allowed(module, project+"internal/notify/telegram") {
			t.Fatal("outbound adapter or Studio privileges leaked", module)
		}
	}
	for _, root := range []string{"internal", "media", "cmd/radio"} {
		err := filepath.WalkDir(filepath.Join("../..", root), func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
				return nil
			}
			f, err := parser.ParseFile(token.NewFileSet(), path, nil, parser.ImportsOnly)
			if err != nil {
				return err
			}
			dir, err := filepath.Rel("../..", filepath.Dir(path))
			if err != nil {
				return err
			}
			pkg := filepath.ToSlash(dir)
			for _, imp := range f.Imports {
				dep, err := strconv.Unquote(imp.Path.Value)
				if err != nil {
					return err
				}
				if !allowed(pkg, dep) {
					t.Errorf("forbidden dependency %s -> %s", pkg, dep)
				}
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}
