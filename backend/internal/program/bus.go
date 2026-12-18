package program

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"fmt"
	"log"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/recording"
	"github.com/shanth1/podcaster/station/internal/scenes"
	"github.com/shanth1/podcaster/station/internal/video"
	"github.com/shanth1/podcaster/station/internal/wire"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
)

type Mix struct {
	ScreenLevels map[string]int32 `json:"screenLevels,omitempty"`
	Sources      []video.Source   `json:"sources"`
	Engine       string           `json:"engine"`
	Actual       string           `json:"actual"`
	Effect       string           `json:"effect"`
	Scene        string           `json:"scene"`
	Levels       map[string]int32 `json:"levels"`
	Revision     uint64           `json:"revision"`
	Applied      uint64           `json:"applied"`
	Fallback     bool             `json:"fallback"`
}
type segment struct {
	seq  uint64
	data []byte
}

type session struct {
	id, worker, lease string
	token             string
	allowEmpty        bool
	waitForHost       bool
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
	workers       map[string]worker
	now           func() time.Time
}

func New(url, key, dir string, ticket func() (string, error)) *Bus {
	return &Bus{
		rec: recorder{archive: recording.Archive{Dir: dir}}, url: url, key: key, dir: dir, ticket: ticket,
		mix:     Mix{Scene: "auto", Engine: "auto", Sources: []video.Source{}, Levels: map[string]int32{"host": 100}, Revision: 1},
		workers: make(map[string]worker), now: time.Now,
	}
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
	b.mix.Actual = ""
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

// WaitForHost disarms the input timeout only for the current assignment.
func (b *Bus) WaitForHost(run string, waiting bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if s := b.current; s != nil && s.id == run {
		s.waitForHost = waiting
	}
}

func (b *Bus) Poll(ctx context.Context, w *wire.Worker) (*wire.Job, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if w.Id == "" || w.Protocol != wire.Protocol {
		return &wire.Job{}, nil
	}
	now := b.now()
	for id, last := range b.workers {
		if now.Sub(last.last) > 10*time.Second {
			delete(b.workers, id)
		}
	}
	if _, known := b.workers[w.Id]; !known && len(b.workers) >= 64 {
		return &wire.Job{}, nil
	}
	candidate := worker{now, w.Gpu, w.Server}
	b.workers[w.Id] = candidate
	s := b.current
	if s == nil || (s.worker != "" && s.worker != w.Id) {
		return &wire.Job{}, nil
	}
	if s.worker == "" && !candidate.capabilities().supports(b.target(b.engines(now))) {
		return &wire.Job{}, nil
	}
	msg := &wire.Job{Engine: b.mix.Engine, Effect: b.mix.Effect, Id: s.id, Lease: s.lease, Scene: b.mix.Scene, Revision: b.mix.Revision, AllowEmpty: s.allowEmpty, WaitForHost: s.waitForHost}
	for _, src := range b.mix.Sources {
		msg.Sources = append(msg.Sources, &wire.VideoSource{Owner: src.Owner, Kind: src.Kind})
	}
	for _, identity := range orderedParticipants(b.mix.Levels) {
		level := &wire.ParticipantLevel{Identity: identity, Gain: b.mix.Levels[identity]}
		if gain, ok := b.mix.ScreenLevels[identity]; ok {
			level.ScreenGain = &gain
		}
		msg.Levels = append(msg.Levels, level)
	}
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
		case "gpu_failed", "renderer_unavailable", "renderer_disconnected", "host_media_missing", "livekit_failed", "encoder_failed", "output_stalled", "input_lost":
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
		b.mix.Actual = out.Engine
		if out.Engine == "cpu" && b.workers[s.worker].server {
			b.mix.Actual = "server"
		}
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

const maxParticipants = scenes.MaxSources / 2

func validParticipant(identity string) bool {
	return identity == "host" || strings.HasPrefix(identity, "guest-") && len(identity) > len("guest-")
}

func cloneLevels(levels map[string]int32) map[string]int32 {
	clone := make(map[string]int32, len(levels))
	for identity, gain := range levels {
		clone[identity] = gain
	}
	return clone
}

func orderedParticipants(levels map[string]int32) []string {
	guests := make([]string, 0, len(levels))
	for identity := range levels {
		if identity != "host" {
			guests = append(guests, identity)
		}
	}
	sort.Strings(guests)
	return append([]string{"host"}, guests...)
}

func (b *Bus) Configure(m Mix) bool {
	scene, ok := scenes.Find(m.Scene)
	if !ok || len(m.Levels) == 0 || len(m.Levels) > maxParticipants {
		return false
	}
	if _, ok := m.Levels["host"]; !ok {
		return false
	}
	for identity, gain := range m.Levels {
		if !validParticipant(identity) || gain < 0 || gain > 200 {
			return false
		}
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.mix.Revision != m.Revision || len(b.mix.Levels) != len(m.Levels) {
		return false
	}
	for id := range m.Levels {
		if _, exists := b.mix.Levels[id]; !exists {
			return false
		}
	}
	if len(m.ScreenLevels) != len(b.mix.ScreenLevels) {
		return false
	}
	for owner, gain := range m.ScreenLevels {
		if _, ok := b.mix.ScreenLevels[owner]; !ok || gain < 0 || gain > 200 {
			return false
		}
	}
	if m.Engine == "" {
		m.Engine = b.mix.Engine
	}
	switch m.Engine {
	case "auto", "gpu", "server", "cpu":
	default:
		return false
	}
	if b.current != nil && b.mix.Engine != m.Engine {
		return false
	}
	if scene.GPUOnly {
		if m.Engine == "cpu" || m.Engine == "server" {
			return false
		}
		// A CPU lease cannot migrate when another worker appears.
		if m.Scene != b.mix.Scene && b.current != nil && b.mix.Actual != "gpu" {
			return false
		}
	}
	switch m.Effect {
	case "", "mono", "sepia":
	default:
		return false
	}
	if !validOrder(b.mix.Sources, m.Sources) {
		return false
	}
	b.mix.Sources = slices.Clone(m.Sources)
	b.mix.Engine = m.Engine
	b.mix.Effect = m.Effect
	b.mix.Scene = m.Scene
	b.mix.Levels = cloneLevels(m.Levels)
	b.mix.ScreenLevels = cloneLevels(m.ScreenLevels)
	b.mix.Revision++
	return true
}

// EnsureParticipant is idempotent. It returns false for an invalid identity or
// when adding a new participant would exceed the participant limit.
func (b *Bus) EnsureParticipant(identity string) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if !validParticipant(identity) {
		return false
	}
	if _, ok := b.mix.Levels[identity]; ok {
		return true
	}
	if len(b.mix.Levels) >= maxParticipants {
		return false
	}
	b.mix.Levels[identity] = 100
	b.mix.Revision++
	return true
}

// RemoveParticipant is idempotent for guests. The required host is never removed.
func (b *Bus) RemoveParticipant(identity string) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if identity == "host" || !validParticipant(identity) {
		return false
	}
	if _, ok := b.mix.Levels[identity]; !ok {
		return true
	}
	delete(b.mix.Levels, identity)
	delete(b.mix.ScreenLevels, identity)
	b.mix.Sources = slices.DeleteFunc(b.mix.Sources, func(s video.Source) bool { return s.Owner == identity })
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
	mix := b.mix
	mix.Levels = cloneLevels(b.mix.Levels)
	mix.ScreenLevels = cloneLevels(b.mix.ScreenLevels)
	mix.Sources = append([]video.Source{}, b.mix.Sources...)
	return mix, len(b.viewers), state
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
