package program

import (
	"crypto/rand"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/shanth1/podcaster/station/internal/recording"
)

type recorder struct {
	archive recording.Archive
	mu      sync.Mutex
	queue   chan []byte
	done    chan struct{}
	state   string
	file    string
}

func (r *recorder) start(dir string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.queue != nil {
		return false
	}
	queue := make(chan []byte, 4)
	r.queue = queue
	r.done = make(chan struct{})
	r.state = "writing"
	r.file = filepath.Join(dir, time.Now().UTC().Format("2006-01-02_15-04-05_")+rand.Text()[:8]+".partial.ts")
	go r.write(dir, r.file, queue, r.done)
	return true
}

func (r *recorder) write(dir, name string, q <-chan []byte, done chan struct{}) {
	defer close(done)
	err := os.MkdirAll(dir, 0700)
	var ranges []int
	if err == nil {
		var f *os.File
		f, err = os.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err == nil {
			for data := range q {
				if _, err = f.Write(data); err != nil {
					break
				}
				ranges = append(ranges, len(data))
			}
			if e := f.Close(); err == nil {
				err = e
			}
		}
	}
	// Never hold the media queue lock during disk operations.
	r.mu.Lock()
	complete := err == nil && len(ranges) > 0 && r.state == "saving"
	r.mu.Unlock()
	if complete {
		name, err = r.archive.Finish(name, ranges)
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if complete && err == nil {
		r.file, r.state = name, "saved"
	} else {
		r.state = "failed"
	}
	r.queue = nil
}

func (r *recorder) append(data []byte) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.state != "writing" {
		return
	}
	select {
	case r.queue <- data:
	default:
		r.state = "failed"
		close(r.queue)
	}
}

func (r *recorder) stop() {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.state == "writing" {
		r.state = "saving"
		close(r.queue)
	}
}

func (r *recorder) status() (string, string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.state == "saved" {
		return r.state, r.file
	}
	return r.state, ""
}

func (b *Bus) WaitRecording() {
	b.rec.mu.Lock()
	done := b.rec.done
	b.rec.mu.Unlock()
	if done != nil {
		<-done
	}
}

func (r *recorder) active() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.queue != nil {
		return filepath.Base(r.file)
	}
	return ""
}
func (b *Bus) Recordings() (recording.Catalog, error) {
	return b.rec.archive.List(b.rec.active())
}
func (b *Bus) OpenRecording(id string) (*os.File, error) {
	if id == b.rec.active() {
		return nil, os.ErrPermission
	}
	return b.rec.archive.Open(id)
}
func (b *Bus) Playlist(id string) (string, error) {
	return b.rec.archive.Playlist(id)
}
func (b *Bus) ChangeRecording(id, title string, remove bool) error {
	if id == b.rec.active() {
		return os.ErrPermission
	}
	if err := b.rec.archive.Change(id, title, remove); err != nil {
		return err
	}
	b.rec.mu.Lock()
	defer b.rec.mu.Unlock()
	if remove && filepath.Base(b.rec.file) == id {
		b.rec.file = ""
		b.rec.state = ""
	}
	return nil
}
