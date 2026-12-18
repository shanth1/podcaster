package main

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/shanth1/podcaster/station/internal/access"
	"github.com/shanth1/podcaster/station/internal/lan"
	"github.com/shanth1/podcaster/station/internal/notify"
	"github.com/shanth1/podcaster/station/internal/notify/telegram"
	"github.com/shanth1/podcaster/station/internal/room"
	"github.com/shanth1/podcaster/station/internal/rtc"
	"github.com/shanth1/podcaster/station/internal/studio"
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
	web := flag.String("web", "frontend/dist", "built station assets")
	worker := flag.String("worker", "", "optional local renderer executable")
	rpcAddr := flag.String("rpc", "127.0.0.1:18091", "renderer gRPC address")
	lanDir := flag.String("lan", os.Getenv("STATION_LAN_DIR"), "private LAN TLS directory")
	admin := flag.String("admin", "", "local control command")
	flag.Parse()
	dir := env("STUDIO_DIR", "data/studio")
	if *admin != "" {
		return control(dir, *admin)
	}
	origin := os.Getenv("STUDIO_ORIGIN")
	host, _, err := net.SplitHostPort(*addr)
	if err != nil {
		return err
	}
	remote := !net.ParseIP(host).IsLoopback() && os.Getenv("DEV_LOOPBACK") != "1"
	signalURL := env("LIVEKIT_URL", "ws://127.0.0.1:17880")
	u, err := url.Parse(signalURL)
	if err != nil || u.Hostname() == "" || (u.Scheme != "ws" && u.Scheme != "wss") {
		return fmt.Errorf("invalid LIVEKIT_URL")
	}
	key, secret := os.Getenv("STUDIO_KEY"), os.Getenv("LIVEKIT_SECRET")
	if len(secret) < 32 {
		return fmt.Errorf("LIVEKIT_SECRET requires 32 or more characters")
	}
	if origin != "" {
		key = ""
		if remote && !strings.HasPrefix(origin, "https://") {
			return fmt.Errorf("remote passkeys require HTTPS")
		}
	}
	if remote && (origin == "" && len(key) < 24 || u.Scheme != "wss") {
		return fmt.Errorf("non-loopback server requires STUDIO_ORIGIN or LAN STUDIO_KEY (24+ characters) and wss LIVEKIT_URL")
	}
	assets := os.DirFS(*web)
	if _, err := fs.Stat(assets, "index.html"); err != nil {
		return fmt.Errorf("build frontend first: %w", err)
	}
	var site struct {
		Room string
		Chat bool
	}
	raw, err := fs.ReadFile(assets, "site.json")
	if err != nil || json.Unmarshal(raw, &site) != nil {
		return fmt.Errorf("build the station site first")
	}
	if _, err = room.New([]string{site.Room}); err != nil {
		return err
	}
	workerKey := os.Getenv("WORKER_KEY")
	if *worker != "" && (!remote || *lanDir != "") && workerKey == "" {
		workerKey = rand.Text() + rand.Text()
	}
	if len(workerKey) < 32 {
		return fmt.Errorf("WORKER_KEY requires at least 32 characters")
	}
	watch := os.Getenv("WATCH_KEY")
	if watch != "" && (len(watch) < 16 || origin == "" && (key == "" || key == watch)) {
		return fmt.Errorf("WATCH_KEY requires 16+ characters and a separate STUDIO_KEY")
	}
	api, err := url.Parse(env("LIVEKIT_API", "http://127.0.0.1:17880"))
	if err != nil || api.Host == "" || (api.Scheme != "http" && api.Scheme != "https") {
		return fmt.Errorf("invalid LIVEKIT_API")
	}
	bridge := rtc.New(api.String(), "station", secret)
	var store *access.Store
	var routes []notify.Route
	var channel string
	var bot *telegram.Bot
	var botLink func() string
	adminChat := os.Getenv("TELEGRAM_ADMIN_CHAT_ID")
	token := os.Getenv("TELEGRAM_BOT_TOKEN")
	if origin != "" {
		routes, channel, err = telegram.Routes(token, adminChat, os.Getenv("TELEGRAM_CHANNEL"))
		if err != nil {
			log.Printf("Telegram routes disabled: %v", err)
		}
		if token != "" {
			bot, err = telegram.OpenBot(dir, token, adminChat)
			if err != nil {
				log.Printf("Telegram polling disabled: %v", err)
			} else {
				botLink = bot.Link
				routes = append(routes, notify.Route{Audience: notify.Viewers, Adapter: bot, Timeout: 5 * time.Minute})
			}
		}
	}
	hub := notify.New(routes...)
	defer hub.Close()
	if origin != "" {
		store, err = access.Open(dir, origin, hub.Alert)
		if err != nil {
			return err
		}
	}
	app := studio.New(studio.Config{
		Access: store, Origin: origin, Channel: channel, BotLink: botLink,
		Feedback: adminChat != "", Notifications: hub, PairDir: os.Getenv("PAIR_DIR"),
		Web: assets, SignalURL: signalURL, StudioKey: key, WatchKey: watch,
		Secure: remote, Room: site.Room, Chat: site.Chat,
	}, bridge, env("RENDER_SIGNAL_URL", signalURL), workerKey, env("RECORDINGS_DIR", "recordings"))
	defer app.Close()
	if store != nil {
		adminServer, err := serveControl(dir, store, hub, app)
		if err != nil {
			return err
		}
		defer adminServer.Close()
	}
	rpc, err := net.Listen("tcp", *rpcAddr)
	if err != nil {
		return err
	}
	defer rpc.Close()
	service := app.Bus().RPC()
	defer service.Stop()
	listener, err := net.Listen("tcp", *addr)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if bot != nil {
		go bot.Run(ctx)
	}
	go app.MonitorSources(ctx, bridge.Publishers)
	handler := bridge.Signaling(app, api, app.AcceptSignal)
	if *lanDir != "" {
		if domain := os.Getenv("STATION_TLS_DOMAIN"); domain != "" {
			if domain != u.Hostname() || !strings.HasSuffix(domain, ".ts.net") {
				return fmt.Errorf("unexpected TLS domain")
			}
		} else if err = lan.Prepare(u.Hostname(), *lanDir); err != nil {
			return err
		}
	}
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, IdleTimeout: time.Minute, BaseContext: func(net.Listener) context.Context { return ctx }}
	done := make(chan error, 3)
	go func() { done <- service.Serve(rpc) }()
	if *worker != "" {
		cmd := exec.Command(*worker)
		cmd.Stdout = os.Stdout
		cmd.Stderr = os.Stderr
		cmd.Env = []string{
			"SERVER_WORKER=1", "BEVY_RENDERER=" + os.Getenv("BEVY_RENDERER"),
			"PATH=" + os.Getenv("PATH"), "HOME=" + os.Getenv("HOME"), "TMPDIR=" + os.TempDir(),
			"WORKER_KEY=" + workerKey, "WORKER_URL=http://" + rpc.Addr().String(),
		}
		if err := cmd.Start(); err != nil {
			return err
		}
		exited := make(chan struct{})
		go func() {
			err := cmd.Wait()
			close(exited)
			log.Printf("local renderer exited: %v", err)
		}()
		defer func() {
			cmd.Process.Signal(syscall.SIGTERM)
			select {
			case <-exited:
			case <-time.After(5 * time.Second):
				cmd.Process.Kill()
				<-exited
			}
		}()
	}
	if *lanDir != "" {
		go func() { done <- server.ServeTLS(listener, *lanDir+"/server.pem", *lanDir+"/server.key") }()
		fmt.Printf("Podcaster LAN · https://%s/studio · https://%s/watch\n", u.Host, u.Host)
	} else {
		go func() { done <- server.Serve(listener) }()
		fmt.Printf("Podcaster · http://%s/studio\n", listener.Addr())
	}
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		drain, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return server.Shutdown(drain)
	}
}
