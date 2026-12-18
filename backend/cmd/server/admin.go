package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/shanth1/podcaster/station/internal/access"
	"github.com/shanth1/podcaster/station/internal/notify"
	"github.com/shanth1/podcaster/station/internal/studio"
	qr "github.com/skip2/go-qrcode"
)

func controlPath(dir string) string { return filepath.Join(dir, "control.sock") }

// This mux is never registered on a TCP listener. SSH operators invoke the
// existing server binary in the web container, including in the scratch image.
func serveControl(dir string, store *access.Store, hub *notify.Hub, app *studio.Server) (*http.Server, error) {
	path := controlPath(dir)
	if info, err := os.Lstat(path); err == nil {
		if info.Mode()&os.ModeSocket == 0 {
			return nil, errors.New("invalid control socket path")
		}
		conn, e := net.DialTimeout("unix", path, time.Second)
		if e == nil {
			conn.Close()
			return nil, errors.New("station already running")
		}
		if err = os.Remove(path); err != nil {
			return nil, err
		}
	}
	l, err := net.Listen("unix", path)
	if err != nil {
		return nil, err
	}
	if err = os.Chmod(path, 0600); err != nil {
		l.Close()
		return nil, err
	}
	mux := http.NewServeMux()
	for _, action := range []string{"owner", "recover-owner"} {
		mux.HandleFunc("POST /"+action, func(w http.ResponseWriter, r *http.Request) {
			link, err := store.Issue(action == "recover-owner")
			if err != nil {
				http.Error(w, err.Error(), 409)
				return
			}
			fmt.Fprintln(w, link)
		})
	}
	mux.HandleFunc("POST /idle", func(w http.ResponseWriter, r *http.Request) {
		if !app.Idle() {
			http.Error(w, "Active broadcast. Finish it before deployment.", 409)
		}
	})
	mux.HandleFunc("POST /notifications", func(w http.ResponseWriter, r *http.Request) {
		out := json.NewEncoder(w)
		out.SetIndent("", "  ")
		_ = out.Encode(hub.Status())
	})
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 3 * time.Second, IdleTimeout: 5 * time.Second}
	go server.Serve(l)
	return server, nil
}

func control(dir, action string) error {
	client := http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", controlPath(dir))
	}}}
	resp, err := client.Post("http://station/"+action, "", nil)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return err
	}
	text := strings.TrimSpace(string(raw))
	if resp.StatusCode != 200 {
		return errors.New(text)
	}
	if action == "owner" || action == "recover-owner" {
		code, err := qr.New(text, qr.Medium)
		if err != nil {
			return err
		}
		fmt.Println("Private registration link (5 min)")
		fmt.Println(code.ToSmallString(false))
	}
	fmt.Println(text)
	return nil
}
