package station

import (
	"embed"
	"fmt"
	"html/template"
	"net/http"
	"slices"
	"time"

	"github.com/shanth1/podcaster/station/internal/broadcast"
	"github.com/shanth1/podcaster/station/internal/broadcast/memory"
	"github.com/shanth1/podcaster/station/internal/broadcast/simulator"
	"github.com/shanth1/podcaster/station/internal/broadcast/transport"
	"github.com/shanth1/podcaster/station/internal/httpapi"
	"github.com/shanth1/podcaster/station/internal/room"
	"github.com/shanth1/podcaster/station/media/scenes"
)

type Config struct {
	Rooms   []string
	Startup time.Duration
	Disable []string
}

type module struct {
	name, panel string
	mount       func(*http.ServeMux, []string)
}

type panel struct{ Name, Path string }
type info struct {
	Profile string         `json:"profile"`
	Rooms   []string       `json:"rooms"`
	Scenes  []scenes.Scene `json:"scenes"`
	Modules []string       `json:"modules"`
	Panels  []panel        `json:"-"`
}

type App struct {
	mux  *http.ServeMux
	runs *broadcast.Service
	info info
}

//go:embed web/*
var web embed.FS

func New(cfg Config) (*App, error) {
	catalog, err := room.New(cfg.Rooms)
	if err != nil {
		return nil, err
	}
	if cfg.Startup < 0 || cfg.Startup > time.Minute {
		return nil, fmt.Errorf("startup must be between 0 and 1m")
	}
	manifests, err := scenes.Load()
	if err != nil {
		return nil, err
	}
	ids := catalog.IDs()
	engine := simulator.New(manifests, cfg.Startup)
	a := &App{
		mux:  http.NewServeMux(),
		runs: broadcast.New(memory.New(ids), engine),
		info: info{Profile: "local", Rooms: ids, Scenes: manifests, Modules: []string{"room", "broadcast"}},
	}
	modules := optionalModules()
	for _, name := range cfg.Disable {
		if !slices.ContainsFunc(modules, func(m module) bool { return m.name == name }) {
			return nil, fmt.Errorf("unknown optional module %q", name)
		}
	}
	for _, m := range modules {
		if slices.Contains(cfg.Disable, m.name) {
			continue
		}
		m.mount(a.mux, ids)
		a.info.Modules = append(a.info.Modules, m.name)
		a.info.Panels = append(a.info.Panels, panel{m.name, m.panel})
	}
	page, err := template.ParseFS(web, "web/index.html")
	if err != nil {
		return nil, err
	}
	render := func(w http.ResponseWriter, r *http.Request) {
		id := r.URL.Query().Get("room")
		if id == "" {
			id = ids[0]
		}
		if !slices.Contains(ids, id) {
			http.Error(w, "Комната не найдена", http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		page.Execute(w, struct {
			info
			Room   string
			Viewer bool
		}{a.info, id, r.URL.Path == "/watch"})
	}
	a.mux.HandleFunc("GET /{$}", render)
	a.mux.HandleFunc("GET /studio", render)
	a.mux.HandleFunc("GET /watch", render)
	for _, asset := range []string{"web/studio.css", "web/studio.js", "web/feed.js"} {
		a.mux.HandleFunc("GET /"+asset, func(w http.ResponseWriter, r *http.Request) {
			http.ServeFileFS(w, r, web, asset)
		})
	}
	a.mux.HandleFunc("GET /api/config", func(w http.ResponseWriter, r *http.Request) {
		httpapi.JSON(w, 200, a.info)
	})
	transport.Mount(a.mux, a.runs, engine, manifests)
	return a, nil
}

func (a *App) Close() { a.runs.Close() }

func (a *App) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	a.mux.ServeHTTP(w, r)
}
