package program

import (
	"maps"
	"slices"
	"strings"

	"github.com/shanth1/podcaster/station/internal/video"
)

// Keep existing positions, append new publications deterministically, and
// ignore late observations of a membership already removed by the host.
func (b *Bus) SyncSources(present video.Publications) {
	b.mu.Lock()
	defer b.mu.Unlock()
	available := make(map[video.Source]bool)
	for _, src := range present.Slots {
		if _, allowed := b.mix.Levels[src.Owner]; allowed && src.Valid() {
			available[src] = true
		}
	}
	// Only a matching, authorized screen can enable its audio. Forget
	// the gain when sharing ends, even if the microphone stays connected.
	levels := make(map[string]int32)
	for _, owner := range present.ScreenAudio {
		if available[video.Screen(owner)] {
			gain, ok := b.mix.ScreenLevels[owner]
			if !ok {
				gain = 100
			}
			levels[owner] = gain
		}
	}
	next := make([]video.Source, 0, len(available))
	for _, src := range b.mix.Sources {
		if available[src] {
			next = append(next, src)
			delete(available, src)
		}
	}
	start := len(next)
	for src := range available {
		next = append(next, src)
	}
	slices.SortFunc(next[start:], func(a, b video.Source) int {
		if a.Owner == b.Owner {
			return strings.Compare(a.Kind, b.Kind)
		}
		if a.Owner == "host" {
			return -1
		}
		if b.Owner == "host" {
			return 1
		}
		return strings.Compare(a.Owner, b.Owner)
	})
	if !slices.Equal(next, b.mix.Sources) || !maps.Equal(levels, b.mix.ScreenLevels) {
		b.mix.ScreenLevels = levels
		b.mix.Sources = next
		b.mix.Revision++
	}
}

func validOrder(current, next []video.Source) bool {
	if len(current) != len(next) {
		return false
	}
	for i, src := range next {
		if !slices.Contains(current, src) || slices.Contains(next[:i], src) {
			return false
		}
	}
	return true
}
