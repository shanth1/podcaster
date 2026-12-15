package scenes

import (
	"testing"
	"testing/fstest"
)

func TestDiscoverByDirectory(t *testing.T) {
	fsys := fstest.MapFS{"demo/scene.json": {Data: []byte(`{"id":"demo","name":"Demo","schema":1,"color":"#ffaa77"}`)}}
	got, err := discover(fsys)
	if err != nil || len(got) != 1 || got[0].ID != "demo" {
		t.Fatal(got, err)
	}
	for _, bad := range []string{
		`{}`,
		`{"id":"other","schema":1,"name":"X","color":"#ffffff"}`,
		`{"id":"demo","schema":2,"name":"X","color":"#ffffff"}`,
		`{"id":"demo","schema":1,"name":"X","color":"red"}`,
	} {
		fsys["demo/scene.json"].Data = []byte(bad)
		if _, err := discover(fsys); err == nil {
			t.Error("accepted", bad)
		}
	}
}
