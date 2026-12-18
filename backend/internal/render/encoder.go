package render

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"

	lksdk "github.com/livekit/server-sdk-go/v2"
	"github.com/shanth1/podcaster/station/internal/wire"
)

type renderState struct {
	revision uint64
	fallback bool
	engine   string
}

type Sink func(ctx context.Context, out *wire.Output) error

func Run(parent context.Context, job *atomic.Pointer[wire.Job], report Sink) error {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	initial := job.Load()
	var in inputs
	room, err := lksdk.ConnectToRoomWithToken(initial.Url, initial.Token, in.callbacks(ctx, cancel))
	if err != nil {
		return fmt.Errorf("join studio: %w", err)
	}
	defer room.Disconnect()
	if !initial.AllowEmpty {
		if err = in.wait(ctx); err != nil {
			return err
		}
	}
	dir, err := os.MkdirTemp("", "podcaster-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	reader, writer, err := os.Pipe()
	if err != nil {
		return err
	}
	defer reader.Close()
	defer writer.Close()
	cmd := exec.CommandContext(ctx, "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
		"-probesize", "32", "-analyzeduration", "0", "-f", "rawvideo", "-pix_fmt", "yuv420p", "-s", "1280x720", "-framerate", "25", "-i", "pipe:0",
		"-probesize", "32", "-analyzeduration", "0", "-f", "s16le", "-ar", "48000", "-ac", "1", "-i", "pipe:3",
		"-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-crf", "22", "-maxrate", "2400k", "-bufsize", "2400k", "-g", "25", "-sc_threshold", "0",
		"-c:a", "aac", "-b:a", "96k", "-f", "hls", "-hls_time", "1", "-hls_list_size", "5", "-hls_flags", "temp_file+delete_segments", "-hls_segment_filename", "%d.ts", "index.m3u8")
	cmd.ExtraFiles = []*os.File{reader}
	cmd.Dir = dir
	cmd.Stderr = os.Stderr
	videoIn, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	defer videoIn.Close()
	if err = cmd.Start(); err != nil {
		return err
	}
	reader.Close()
	defer func() { cancel(); cmd.Wait() }()
	reply := make(chan error, 1)
	var applied atomic.Pointer[renderState]
	go func() {
		err := publish(ctx, dir, initial, &applied, report)
		reply <- err
		cancel()
	}()
	defer func() {
		cancel()
		if e := <-reply; e != nil && !errors.Is(e, context.Canceled) {
			log.Printf("segment upload: %v", e)
		}
	}()
	// FFmpeg probes the two pipes independently. Keep each writer free to advance.
	var writers sync.WaitGroup
	pipe := func(w io.Writer, size int) chan []byte {
		queue := make(chan []byte, size)
		writers.Go(func() {
			for {
				select {
				case <-ctx.Done():
					return
				case block := <-queue:
					if _, e := w.Write(block); e != nil {
						cancel()
						return
					}
				}
			}
		})
		return queue
	}
	images, sounds := pipe(videoIn, 6), pipe(writer, 6)
	defer func() { cancel(); writers.Wait() }()
	path := os.Getenv("BEVY_RENDERER")
	if initial.Engine == "cpu" || initial.Engine == "server" {
		path = ""
	}
	composite := newCompositor(ctx, path)
	composite.gpuOnly = initial.Engine == "gpu"
	defer composite.close()
	start := time.Now()
	last := start
	everActive := false
	for n := 0; ctx.Err() == nil; n++ {
		target := start.Add(time.Duration(n) * time.Second / fps)
		if time.Since(target) > 2*time.Second {
			return errors.New("encoder overload")
		}
		if delay := time.Until(target); delay > 0 {
			time.Sleep(delay)
		}
		params := job.Load()
		frameData := make([]byte, width*height*3/2)
		sound := make([]byte, samples*2)
		sources, active := in.snapshot(sound, params)
		layout, ok := layoutFor(params, sources)
		if params.WaitForHost {
			last = time.Now()
		} else if active {
			last = time.Now()
			everActive = true
		} else if time.Since(last) > time.Minute && (!initial.AllowEmpty || everActive) {
			return errors.New("input_lost")
		}
		if !composite.draw(frameData, layout, sources, n) {
			ok = false
		}
		engine := "cpu"
		if composite.process != nil {
			engine = "gpu"
		} else if composite.gpuOnly || layout.GPUOnly {
			return errors.New("gpu_failed")
		}
		select {
		case sounds <- sound:
		case <-ctx.Done():
			return ctx.Err()
		}
		select {
		case images <- frameData:
		case <-ctx.Done():
			return ctx.Err()
		}
		applied.Store(&renderState{params.Revision, !ok, engine})
	}
	return ctx.Err()
}

func publish(ctx context.Context, dir string, job *wire.Job, applied *atomic.Pointer[renderState], report Sink) error {
	tick := time.NewTicker(80 * time.Millisecond)
	defer tick.Stop()
	var next uint64
	var ack renderState
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-tick.C:
			path := filepath.Join(dir, fmt.Sprintf("%d.ts", next))
			data, err := os.ReadFile(path)
			if err != nil && !os.IsNotExist(err) {
				return err
			}
			state := applied.Load()
			if state == nil || *state == ack && data == nil {
				continue
			}
			out := &wire.Output{Id: job.Id, Lease: job.Lease, Sequence: next, Segment: data, Applied: state.revision, Fallback: state.fallback, Engine: state.engine}
			if err = report(ctx, out); err != nil {
				return err
			}
			ack = *state
			if data != nil {
				next++
			}
		}
	}
}
