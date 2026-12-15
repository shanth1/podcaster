package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/shanth1/podcaster/station/internal/station"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	addr := flag.String("addr", "127.0.0.1:8080", "local HTTP address")
	rooms := flag.String("rooms", "studio,relay", "comma-separated room IDs")
	startup := flag.Duration("startup", 900*time.Millisecond, "simulated first frame delay")
	disable := flag.String("disable", "", "comma-separated optional modules to omit")
	flag.Parse()
	cfg := station.Config{Rooms: strings.Split(*rooms, ","), Startup: *startup}
	if *disable != "" {
		cfg.Disable = strings.Split(*disable, ",")
	}
	app, err := station.New(cfg)
	if err != nil {
		return err
	}
	defer app.Close()
	listener, err := net.Listen("tcp", *addr)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	server := &http.Server{
		Handler:           http.NewCrossOriginProtection().Handler(app),
		ReadHeaderTimeout: 5 * time.Second, IdleTimeout: time.Minute,
		BaseContext: func(net.Listener) context.Context { return ctx },
	}
	done := make(chan error, 1)
	go func() { done <- server.Serve(listener) }()
	fmt.Printf("Podcaster · local simulator · http://%s\n", listener.Addr())
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		drain, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return server.Shutdown(drain)
	}
}
