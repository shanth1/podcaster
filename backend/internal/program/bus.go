package program

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/recording"
	"github.com/shanth1/podcaster/station/internal/scenes"
	"github.com/shanth1/podcaster/station/internal/wire"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
)

type Mix struct {
	Scene    string `json:"scene"`
	Host     int32  `json:"host"`
	Guest    int32  `json:"guest"`
	Revision uint64 `json:"revision"`
	Applied  uint64 `json:"applied"`
	Fallback bool   `json:"fallback"`
}
type segment struct {
	seq  uint64
	data []byte
}

type session struct {
	id, worker, lease string
	token             string
	allowEmpty        bool
	last              time.Time
	segments          []segment
	failed            chan error
	ready             chan struct{}
}

type Bus struct {
	wire.UnimplementedRenderServer
	mu            sync.Mutex
	url, key, dir string
	ticket        func() (string, error)
	current       *session
	mix           Mix
	rec           recorder
	viewers       map[string]time.Time
	workers       map[string]time.Time
	now           func() time.Time
}

func New(url, key, dir string, ticket func() (string, error)) *Bus {
	return &Bus{rec: recorder{archive: recording.Archive{Dir: dir}}, url: url, key: key, dir: dir, ticket: ticket, mix: Mix{Scene: "grid", Host: 100, Guest: 100, Revision: 1}, workers: make(map[string]time.Time), now: time.Now}
}

func (b *Bus) RPC() *grpc.Server {
	server := grpc.NewServer(grpc.UnaryInterceptor(func(ctx context.Context, req any, info *grpc.UnaryServerInfo, next grpc.UnaryHandler) (any, error) {
		auth := metadata.ValueFromIncomingContext(ctx, "authorization")
		if len(auth) != 1 || b.key == "" || subtle.ConstantTimeCompare([]byte(auth[0]), []byte("Bearer "+b.key)) != 1 {
			return nil, status.Error(codes.Unauthenticated, "worker required")
		}
		return next(ctx, req)
	}))
	wire.RegisterRenderServer(server, b)
	return server
}

func (b *Bus) Run(ctx context.Context, job broadcast.Job, ready func()) error {
	s := &session{id: job.RunID, lease: rand.Text(), allowEmpty: job.AllowEmpty, failed: make(chan error, 1), ready: make(chan struct{}), last: time.Now()}
	b.mu.Lock()
	b.current = s
	b.viewers = make(map[string]time.Time)
	b.mix.Applied = 0
	b.mix.Fallback = false
	b.mu.Unlock()
	defer func() {
		b.mu.Lock()
		b.current = nil
		b.viewers = nil
		b.rec.stop()
		b.mu.Unlock()
	}()
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	first := s.ready
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-first:
			ready()
			first = nil
		case err := <-s.failed:
			log.Printf("renderer %s: %v", job.RunID, err)
			return err
		case <-tick.C:
			b.mu.Lock()
			age := time.Since(s.last)
			b.mu.Unlock()
			timeout := 9 * time.Second
			if first != nil {
				timeout = 22 * time.Second
			}
			if age > timeout {
				log.Printf("renderer timeout %s", job.RunID)
				if first != nil {
					return errors.New("renderer_unavailable")
				}
				return errors.New("output_stalled")
			}
		}
	}
}

func (b *Bus) Poll(ctx context.Context, w *wire.Worker) (*wire.Job, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if w.Id == "" {
		return &wire.Job{}, nil
	}
	now := b.now()
	for id, last := range b.workers {
		if now.Sub(last) > 10*time.Second {
			delete(b.workers, id)
		}
	}
	if len(b.workers) < 64 || b.workers[w.Id] != (time.Time{}) {
		b.workers[w.Id] = now
	}
	s := b.current
	if s == nil || (s.worker != "" && s.worker != w.Id) {
		return &wire.Job{}, nil
	}
	msg := &wire.Job{Id: s.id, Lease: s.lease, Scene: b.mix.Scene, Host: b.mix.Host, Guest: b.mix.Guest, Revision: b.mix.Revision, AllowEmpty: s.allowEmpty}
	if s.worker == "" {
		token, err := b.ticket()
		if err != nil {
			return nil, err
		}
		s.worker, s.token = w.Id, token
	}
	msg.Url = b.url
	msg.Token = s.token
	return msg, nil
}

func (b *Bus) Report(ctx context.Context, out *wire.Output) (*wire.Ack, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	s := b.current
	if s == nil || s.id != out.Id || s.lease != out.Lease {
		return nil, status.Error(codes.FailedPrecondition, "stale lease")
	}
	if out.Failure != "" {
		code := "worker_failed"
		switch out.Failure {
		case "renderer_unavailable", "renderer_disconnected", "host_media_missing", "livekit_failed", "encoder_failed", "output_stalled", "input_lost":
			code = out.Failure
		}
		select {
		case s.failed <- errors.New(code):
		default:
		}
		return &wire.Ack{}, nil
	}
	if out.Applied > b.mix.Revision {
		return nil, status.Error(codes.InvalidArgument, "unknown revision")
	}
	if out.Applied >= b.mix.Applied {
		b.mix.Applied = out.Applied
		b.mix.Fallback = out.Fallback
	}
	if len(out.Segment) == 0 {
		return &wire.Ack{}, nil
	}
	if len(out.Segment)%188 != 0 || out.Segment[0] != 0x47 {
		return nil, status.Error(codes.InvalidArgument, "invalid TS")
	}
	var next uint64
	if n := len(s.segments); n > 0 {
		next = s.segments[n-1].seq + 1
	}
	if out.Sequence < next {
		return &wire.Ack{}, nil
	}
	if out.Sequence != next {
		return nil, status.Error(codes.InvalidArgument, "missing segment")
	}
	s.segments = append(s.segments, segment{out.Sequence, out.Segment})
	if len(s.segments) > 10 {
		s.segments[0] = segment{}
		s.segments = s.segments[1:]
	}
	s.last = time.Now()
	b.rec.append(out.Segment)
	if out.Sequence == 1 {
		close(s.ready)
	}
	return &wire.Ack{}, nil
}

func (b *Bus) Configure(m Mix) bool {
	if _, ok := scenes.Find(m.Scene); !ok || m.Host < 0 || m.Host > 200 || m.Guest < 0 || m.Guest > 200 {
		return false
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.mix.Revision != m.Revision {
		return false
	}
	b.mix.Scene = m.Scene
	b.mix.Host = m.Host
	b.mix.Guest = m.Guest
	b.mix.Revision++
	return true
}

func (b *Bus) Snapshot() (Mix, int, string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for id, last := range b.viewers {
		if time.Since(last) > 10*time.Second {
			delete(b.viewers, id)
		}
	}
	state, _ := b.rec.status()
	return b.mix, len(b.viewers), state
}

func (b *Bus) RendererStatus() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.workers) == 0 {
		return "unknown"
	}
	for _, last := range b.workers {
		if b.now().Sub(last) <= 2*time.Second {
			return "healthy"
		}
	}
	return "unavailable"
}

func (b *Bus) Presence(id, run string, active bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.current == nil || b.current.id != run || len(id) != 36 {
		return
	}
	if !active {
		delete(b.viewers, id)
	} else if len(b.viewers) < 4096 {
		b.viewers[id] = time.Now()
	}
}

func (b *Bus) Record(run string, start bool) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.current == nil || b.current.id != run {
		return false
	}
	if start {
		return b.rec.start(b.dir)
	}
	b.rec.stop()
	return true
}

func (b *Bus) File() string { _, p := b.rec.status(); return p }

func (b *Bus) Read(run, name string) ([]byte, string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	s := b.current
	if s == nil || s.id != run || len(s.segments) < 2 {
		return nil, ""
	}
	if name == "index.m3u8" {
		window := s.segments[max(0, len(s.segments)-6):]
		list := fmt.Sprintf("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXT-X-MEDIA-SEQUENCE:%d\n", window[0].seq)
		for _, part := range window {
			list += fmt.Sprintf("#EXTINF:1.000,\n%d.ts\n", part.seq)
		}
		return []byte(list), "application/vnd.apple.mpegurl"
	}
	for _, part := range s.segments {
		if name == fmt.Sprintf("%d.ts", part.seq) {
			return part.data, "video/mp2t"
		}
	}
	return nil, ""
}
