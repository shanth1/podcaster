package recording

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestArchive(t *testing.T) {
	a := Archive{Dir: t.TempDir()}
	tmp := filepath.Join(a.Dir, "test.partial.ts")
	if err := os.WriteFile(tmp, make([]byte, 564), 0600); err != nil {
		t.Fatal(err)
	}
	if list, err := a.List("test.partial.ts"); err != nil || len(list.Items) != 0 {
		t.Fatal(list, err)
	}
	if list, err := a.List(""); err != nil || len(list.Items) != 1 || !list.Items[0].Partial {
		t.Fatal(list, err)
	}
	if _, err := a.Finish(tmp, []int{188, 376}); err != nil {
		t.Fatal(err)
	}
	if err := a.Change("test.ts", "Эфир", false); err != nil {
		t.Fatal(err)
	}
	b := Archive{Dir: a.Dir}
	if list, err := b.List(""); err != nil || len(list.Items) != 1 || list.Items[0].Title != "Эфир" || list.Items[0].Seconds != 2 {
		t.Fatal(list, err)
	}
	if pl, err := b.Playlist("test.ts"); err != nil || !strings.Contains(pl, "#EXT-X-BYTERANGE:376@188") {
		t.Fatal(pl, err)
	}
	if err := os.Symlink(tmp+".other", filepath.Join(a.Dir, "link.ts")); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"link.ts", "../test.ts", ".archive.json", "/etc/passwd"} {
		if _, err := b.Open(bad); err == nil || b.Change(bad, "", true) == nil {
			t.Fatal("accepted", bad)
		}
	}
	if err := b.Change("test.ts", "", true); err != nil {
		t.Fatal(err)
	}
	if _, err := b.Open("test.ts"); err == nil {
		t.Fatal("not deleted")
	}
}
