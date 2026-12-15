// Package radio owns the standalone receiver. It has no station session.
package radio

import (
	"fmt"
	"io/fs"
	"net/http"
)

func New(web fs.FS) (http.Handler, error) {
	if _, err := fs.Stat(web, "index.html"); err != nil {
		return nil, fmt.Errorf("build the Radio client with make radio first: %w", err)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})
	files := http.FileServerFS(web)
	mux.Handle("GET /{$}", files)
	mux.Handle("GET /assets/{file}", files)
	return mux, nil
}
