package render

import (
	"context"
	"encoding/binary"
	"errors"
	"io"
	"log"
	"os"
	"os/exec"
	"time"

	"github.com/shanth1/podcaster/station/internal/scenes"
)

type compositor struct {
	stopping <-chan struct{}
	process  *exec.Cmd
	cancel   context.CancelFunc
	input    io.WriteCloser
	output   io.ReadCloser
	failed   bool
}

func newCompositor(parent context.Context, path string) *compositor {
	c := &compositor{stopping: parent.Done()}
	if path == "" {
		return c
	}
	ctx, cancel := context.WithCancel(parent)
	cmd := exec.CommandContext(ctx, path)
	cmd.Stderr = os.Stderr
	cmd.Env = []string{"PATH=" + os.Getenv("PATH"), "HOME=" + os.Getenv("HOME"), "TMPDIR=" + os.TempDir()}
	var err error
	if c.input, err = cmd.StdinPipe(); err == nil {
		if c.output, err = cmd.StdoutPipe(); err == nil {
			err = cmd.Start()
		}
	}
	if err != nil {
		cancel()
		if c.input != nil {
			c.input.Close()
		}
		if c.output != nil {
			c.output.Close()
		}
		c.failed = true
		log.Printf("Bevy unavailable, using CPU grid: %v", err)
		return c
	}
	c.process, c.cancel = cmd, cancel
	return c
}

func (c *compositor) close() {
	if c.process != nil {
		c.cancel()
		c.process.Wait()
		c.process = nil
	}
}

func (c *compositor) draw(dst []byte, scene scenes.Scene, sources []*frame, n int) bool {
	// The Bevy v1 protocol has exactly two inputs. Use the adaptive CPU grid
	// rather than truncating larger calls or sending it a malformed frame.
	if len(sources) > 2 {
		paint(dst, scenes.DynamicGrid(len(sources)), sources, n)
		return false
	}
	var pair [2]*frame
	copy(pair[:], sources)
	if c.process != nil {
		timer := time.AfterFunc(1500*time.Millisecond, c.cancel)
		err := c.exchange(dst, scene, pair, n)
		timer.Stop()
		if err == nil {
			return true
		}
		c.close()
		select {
		case <-c.stopping:
			return false
		default:
		}
		c.failed = true
		log.Printf("Bevy stopped, using CPU grid: %v", err)
	}
	if c.failed {
		scene, _ = scenes.Find("grid")
	}
	paint(dst, scene, pair[:], n)
	return !c.failed
}

// v1: 72 little-endian u32s, then two tightly packed I420 frames. One I420 reply.
func (c *compositor) exchange(dst []byte, scene scenes.Scene, sources [2]*frame, n int) error {
	var header [288]byte
	offset := 0
	put := func(values ...int) {
		for _, v := range values {
			binary.LittleEndian.PutUint32(header[offset:], uint32(v))
			offset += 4
		}
	}
	put(n, len(scene.Panels), 1, 0)
	for _, s := range sources {
		if s == nil {
			put(0, 0)
			continue
		}
		if s.w < 2 || s.h < 2 || s.w > 3840 || s.h > 2160 || (s.w|s.h)%2 != 0 || len(s.pixels) != s.w*s.h*3/2 {
			return errors.New("unsupported Bevy frame")
		}
		put(s.w, s.h)
	}
	for _, p := range scene.Panels {
		cube := 0
		if p.Cube {
			cube = 1
		}
		put(p.X, p.Y, p.Width, p.Height, p.Source, cube, 0, 0)
	}
	if _, err := c.input.Write(header[:]); err != nil {
		return err
	}
	for _, s := range sources {
		if s != nil {
			if _, err := c.input.Write(s.pixels); err != nil {
				return err
			}
		}
	}
	_, err := io.ReadFull(c.output, dst)
	return err
}
