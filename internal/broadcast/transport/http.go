package transport

import (
	"errors"
	"net/http"
	"slices"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/httpapi"
	"github.com/shanth1/podcaster/station/media/scenes"
)

type Simulator interface {
	Poster(id string) []byte
	Frame(runID string) []byte
	Fail(runID string) bool
}

type handler struct {
	runs   *broadcast.Service
	worker Simulator
	scenes []scenes.Scene
}

func MountStatus(mux *http.ServeMux, runs *broadcast.Service) {
	a := handler{runs: runs}
	mux.HandleFunc("GET /api/rooms/{room}/broadcast", a.status)
	mux.HandleFunc("GET /api/rooms/{room}/events", a.events)
}

func Mount(mux *http.ServeMux, runs *broadcast.Service, worker Simulator, catalog []scenes.Scene) {
	MountStatus(mux, runs)
	a := handler{runs: runs, worker: worker, scenes: catalog}
	mux.HandleFunc("GET /api/scenes/{scene}/poster.svg", func(w http.ResponseWriter, r *http.Request) {
		poster := a.worker.Poster(r.PathValue("scene"))
		if poster == nil {
			httpapi.Error(w, 404, "unknown_scene")
			return
		}
		w.Header().Set("Content-Type", "image/svg+xml")
		w.Write(poster)
	})
	mux.HandleFunc("POST /api/rooms/{room}/broadcast", a.start)
	mux.HandleFunc("POST /api/rooms/{room}/broadcast/{run}/stop", a.stop)
	mux.HandleFunc("POST /api/rooms/{room}/broadcast/{run}/fail", a.fail)
	mux.HandleFunc("GET /api/rooms/{room}/broadcast/{run}/frame.svg", a.frame)
}

func (a *handler) status(w http.ResponseWriter, r *http.Request) {
	st, _, ok := a.runs.Snapshot(r.PathValue("room"))
	if !ok {
		httpapi.Error(w, 404, "unknown_room")
		return
	}
	httpapi.JSON(w, 200, st)
}

func (a *handler) events(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("room")
	if _, _, ok := a.runs.Snapshot(id); !ok {
		httpapi.Error(w, 404, "unknown_room")
		return
	}
	httpapi.Stream(w, r, func() (any, <-chan struct{}) {
		st, changed, _ := a.runs.Snapshot(id)
		return st, changed
	})
}

func (a *handler) start(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Scene string `json:"scene"`
	}
	if !httpapi.Decode(w, r, &input) {
		return
	}
	key := r.Header.Get("Idempotency-Key")
	if key == "" || len(key) > 128 {
		httpapi.Error(w, 400, "invalid_key")
		return
	}
	if !slices.ContainsFunc(a.scenes, func(s scenes.Scene) bool { return input.Scene == s.ID }) {
		httpapi.Error(w, 400, "unknown_scene")
		return
	}
	st, err := a.runs.Start(r.PathValue("room"), input.Scene, key)
	respond(w, st, err)
}

func (a *handler) stop(w http.ResponseWriter, r *http.Request) {
	st, err := a.runs.Stop(r.PathValue("room"), r.PathValue("run"))
	respond(w, st, err)
}

func respond(w http.ResponseWriter, st broadcast.State, err error) {
	switch {
	case errors.Is(err, broadcast.ErrUnknown):
		httpapi.Error(w, 404, "unknown_room")
	case errors.Is(err, broadcast.ErrConflict):
		httpapi.Error(w, 409, "run_conflict")
	case err != nil:
		httpapi.Error(w, 503, "unavailable")
	default:
		httpapi.JSON(w, 202, st)
	}
}

func (a *handler) fail(w http.ResponseWriter, r *http.Request) {
	st, _, ok := a.runs.Snapshot(r.PathValue("room"))
	if !ok || st.RunID != r.PathValue("run") || st.Phase != broadcast.Live || !a.worker.Fail(st.RunID) {
		httpapi.Error(w, 409, "not_live")
		return
	}
	w.WriteHeader(202)
}

func (a *handler) frame(w http.ResponseWriter, r *http.Request) {
	st, _, ok := a.runs.Snapshot(r.PathValue("room"))
	if !ok || st.RunID != r.PathValue("run") || st.Phase != broadcast.Live {
		httpapi.Error(w, 404, "no_signal")
		return
	}
	frame := a.worker.Frame(st.RunID)
	if frame == nil {
		httpapi.Error(w, 404, "no_signal")
		return
	}
	w.Header().Set("Content-Type", "image/svg+xml")
	w.Write(frame)
}
