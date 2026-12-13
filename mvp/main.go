package main

import (
	"context"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/shanth1/podcaster/station/mvp/internal/rtc"
	"github.com/shanth1/podcaster/station/mvp/internal/studio"
)

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	addr := flag.String("addr", "127.0.0.1:8090", "HTTP listen address")
	web := flag.String("web", "frontend/apps/station/dist", "built station assets")
	flag.Parse()
	host, _, err := net.SplitHostPort(*addr)
	if err != nil {
		return err
	}
	remote := !net.ParseIP(host).IsLoopback()
	signalURL := env("LIVEKIT_URL", "ws://127.0.0.1:17880")
	u, err := url.Parse(signalURL)
	if err != nil || u.Hostname() == "" || (u.Scheme != "ws" && u.Scheme != "wss") {
		return fmt.Errorf("invalid LIVEKIT_URL")
	}
	key, secret := os.Getenv("STUDIO_KEY"), os.Getenv("LIVEKIT_SECRET")
	if len(secret) < 32 {
		return fmt.Errorf("LIVEKIT_SECRET requires 32 or more characters")
	}
	if remote && (len(key) < 24 || u.Scheme != "wss") {
		return fmt.Errorf("non-loopback MVP requires STUDIO_KEY (24+ characters) and wss LIVEKIT_URL")
	}
	assets := os.DirFS(*web)
	if _, err := fs.Stat(assets, "index.html"); err != nil {
		return fmt.Errorf("build frontend first: %w", err)
	}
	bridge := rtc.New(env("LIVEKIT_API", "http://127.0.0.1:17880"), "station", secret)
	app := studio.New(studio.Config{Web: assets, SignalURL: signalURL, StudioKey: key, Secure: remote}, bridge)
	defer app.Close()
	listener, err := net.Listen("tcp", *addr)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	server := &http.Server{Handler: app, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, IdleTimeout: time.Minute, BaseContext: func(net.Listener) context.Context { return ctx }}
	done := make(chan error, 1)
	go func() { done <- server.Serve(listener) }()
	fmt.Printf("Podcaster MVP · http://%s/studio\n", listener.Addr())
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		drain, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return server.Shutdown(drain)
	}
}
