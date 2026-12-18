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
	gpuOnly  bool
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
		log.Printf("Bevy unavailable: %v", err)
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
	if c.process != nil {
		timer := time.AfterFunc(1500*time.Millisecond, c.cancel)
		err := c.exchange(dst, scene, sources, n)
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
		log.Printf("Bevy stopped: %v", err)
	}
	if c.gpuOnly || scene.GPUOnly {
		return false
	}
	paint(dst, scene, sources, n)
	return !c.failed
}

// v2: info, 18 source descriptors and 18 panels. Rust packs the tightly
// concatenated I420 frames into one word-aligned GPU storage buffer.
func (c *compositor) exchange(dst []byte, scene scenes.Scene, sources []*frame, n int) error {
	if len(sources) > scenes.MaxSources || len(scene.Panels) > scenes.MaxSources {
		return errors.New("too many Bevy inputs")
	}
	// Do not transfer hidden cameras to the GPU in a close-up or duo.
	var visible [scenes.MaxSources]*frame
	for _, panel := range scene.Panels {
		if panel.Source >= 0 && panel.Source < len(sources) {
			visible[panel.Source] = sources[panel.Source]
		}
	}
	var header [16 + scenes.MaxSources*(16+32)]byte
	offset := 0
	put := func(values ...int) {
		for _, v := range values {
			binary.LittleEndian.PutUint32(header[offset:], uint32(v))
			offset += 4
		}
	}
	effect := map[string]int{"mono": 1, "sepia": 2}[scene.Effect]
	put(n, len(scene.Panels), 2, effect)
	total := 0
	for _, s := range visible {
		if s == nil {
			put(0, 0, 0, 0)
			continue
		}
		if s.w < 2 || s.h < 2 || s.w > 3840 || s.h > 2160 || (s.w|s.h)%2 != 0 || len(s.pixels) != s.w*s.h*3/2 {
			return errors.New("unsupported Bevy frame")
		}
		put(s.w, s.h, 0, 0)
		total += (len(s.pixels) + 3) &^ 3
		if total > 128<<20 {
			return errors.New("Bevy input buffer exceeded")
		}
	}
	offset = 16 + scenes.MaxSources*16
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
	for _, s := range visible {
		if s != nil {
			if _, err := c.input.Write(s.pixels); err != nil {
				return err
			}
		}
	}
	_, err := io.ReadFull(c.output, dst)
	return err
}
