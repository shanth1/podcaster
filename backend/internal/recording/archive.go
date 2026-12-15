// Package recording indexes complete and interrupted MPEG-TS recordings.
// Each program is one file. Byte ranges allow HLS playback without re-encoding.
package recording

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode"
)

type Archive struct {
	Dir string
	mu  sync.Mutex
}
type Entry struct {
	ID       string    `json:"id"`
	Title    string    `json:"title"`
	Modified time.Time `json:"modified"`
	Bytes    int64     `json:"bytes"`
	Seconds  int       `json:"seconds"`
	Partial  bool      `json:"partial"`
}
type Catalog struct {
	Items []Entry `json:"items"`
	Free  uint64  `json:"free"`
}
type metadata struct {
	Title  string
	Ranges []int
}

var valid = regexp.MustCompile(`^[a-zA-Z0-9_-]+(\.partial)?\.ts$`)

func (a *Archive) read() (map[string]metadata, error) {
	m := map[string]metadata{}
	data, err := os.ReadFile(filepath.Join(a.Dir, ".archive.json"))
	if errors.Is(err, fs.ErrNotExist) {
		return m, nil
	}
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(data, &m); err != nil || m == nil {
		return nil, errors.New("invalid recording index")
	}
	return m, nil
}
func (a *Archive) write(m map[string]metadata) error {
	data, err := json.Marshal(m)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(a.Dir, ".archive-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(data)
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), filepath.Join(a.Dir, ".archive.json"))
}
func (a *Archive) Finish(part string, ranges []int) (string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	name := strings.TrimSuffix(part, ".partial.ts") + ".ts"
	m, err := a.read()
	if err != nil {
		return "", err
	}
	m[filepath.Base(name)] = metadata{Ranges: ranges}
	if err = a.write(m); err != nil {
		return "", err
	}
	return name, os.Rename(part, name)
}
func (a *Archive) List(active string) (Catalog, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	list := Catalog{Items: []Entry{}}
	if err := os.MkdirAll(a.Dir, 0700); err != nil {
		return list, err
	}
	files, err := os.ReadDir(a.Dir)
	if err != nil {
		return list, err
	}
	m, err := a.read()
	if err != nil {
		return list, err
	}
	var st syscall.Statfs_t
	if syscall.Statfs(a.Dir, &st) == nil {
		list.Free = uint64(st.Bavail) * uint64(st.Bsize)
	}
	for _, file := range files {
		id := file.Name()
		if !valid.MatchString(id) || id == active {
			continue
		}
		info, e := file.Info()
		if e != nil || !info.Mode().IsRegular() {
			continue
		}
		title := m[id].Title
		if title == "" {
			title = strings.TrimSuffix(id, ".ts")
		}
		list.Items = append(list.Items, Entry{id, title, info.ModTime(), info.Size(), len(m[id].Ranges), strings.HasSuffix(id, ".partial.ts")})
	}
	sort.Slice(list.Items, func(i, j int) bool { return list.Items[i].Modified.After(list.Items[j].Modified) })
	return list, nil
}
func (a *Archive) path(id string) (string, error) {
	if !valid.MatchString(id) {
		return "", fs.ErrInvalid
	}
	path := filepath.Join(a.Dir, id)
	fi, err := os.Lstat(path)
	if err != nil || !fi.Mode().IsRegular() {
		return "", fs.ErrNotExist
	}
	return path, nil
}
func (a *Archive) Open(id string) (*os.File, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	path, err := a.path(id)
	if err != nil {
		return nil, err
	}
	return os.Open(path)
}
func (a *Archive) Change(id, title string, remove bool) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	path, err := a.path(id)
	if err != nil {
		return err
	}
	m, err := a.read()
	if err != nil {
		return err
	}
	if remove {
		if err = os.Remove(path); err != nil {
			return err
		}
		delete(m, id)
	} else {
		title = strings.TrimSpace(title)
		if title == "" || len([]rune(title)) > 80 || strings.IndexFunc(title, unicode.IsControl) >= 0 {
			return fs.ErrInvalid
		}
		item := m[id]
		item.Title = title
		m[id] = item
	}
	return a.write(m)
}
func (a *Archive) Playlist(id string) (string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if _, err := a.path(id); err != nil {
		return "", err
	}
	m, err := a.read()
	if err != nil {
		return "", err
	}
	if len(m[id].Ranges) == 0 {
		return "", fs.ErrNotExist
	}
	var out strings.Builder
	out.WriteString("#EXTM3U\n#EXT-X-VERSION:4\n#EXT-X-TARGETDURATION:1\n#EXT-X-PLAYLIST-TYPE:VOD\n")
	var offset int64
	for _, size := range m[id].Ranges {
		fmt.Fprintf(&out, "#EXTINF:1.0,\n#EXT-X-BYTERANGE:%d@%d\nfile.ts\n", size, offset)
		offset += int64(size)
	}
	return out.String() + "#EXT-X-ENDLIST\n", nil
}
