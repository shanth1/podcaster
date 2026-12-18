// Package video defines input identifiers shared by Studio and the media pipeline.
package video

// Source identifies one slot in the program, not a second membership.
// A camera slot may contain a placeholder while only the microphone is on.
type Source struct {
	Owner string `json:"owner"`
	Kind  string `json:"kind"`
}

func Camera(owner string) Source { return Source{owner, "camera"} }
func Screen(owner string) Source { return Source{owner, "screen"} }

func (v Source) Valid() bool {
	return v.Kind == "camera" || v.Kind == "screen"
}
