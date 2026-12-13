package program

import (
	"crypto/rand"
	"os"
	"path/filepath"
	"sync"
)

type recording struct {
	mu    sync.Mutex
	queue chan []byte
	done  chan struct{}
	state string
	file  string
}

func (r *recording) start(dir string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.state == "writing" || r.state == "saving" {
		return false
	}
	queue := make(chan []byte, 4)
	r.queue = queue
	r.done = make(chan struct{})
	r.state = "writing"
	r.file = filepath.Join(dir, rand.Text()+".ts")
	go r.write(dir, r.file, queue, r.done)
	return true
}

func (r *recording) write(dir, name string, q <-chan []byte, done chan struct{}) {
	defer close(done)
	err := os.MkdirAll(dir, 0700)
	var size int
	if err == nil {
		var f *os.File
		f, err = os.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err == nil {
			for data := range q {
				if _, err = f.Write(data); err != nil {
					break
				}
				size += len(data)
			}
			if e := f.Close(); err == nil {
				err = e
			}
		}
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if err != nil || size == 0 || r.state == "failed" {
		r.state = "failed"
	} else {
		r.state = "saved"
	}
	r.queue = nil
}

func (r *recording) append(data []byte) {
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

func (r *recording) stop() {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.state == "writing" {
		r.state = "saving"
		close(r.queue)
	}
}

func (r *recording) status() (string, string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.state == "saved" {
		return r.state, r.file
	}
	return r.state, ""
}
