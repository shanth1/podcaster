package main

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"fmt"
	"log"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/shanth1/podcaster/station/mvp/internal/render"
	"github.com/shanth1/podcaster/station/mvp/internal/wire"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/metadata"
)

func main() {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		log.Fatal(err)
	}
	target, err := url.Parse(os.Getenv("WORKER_URL"))
	key := os.Getenv("WORKER_KEY")
	if err != nil || target.Host == "" || (target.Scheme != "https" && target.Scheme != "http") || len(key) < 32 {
		log.Fatal("set WORKER_URL and WORKER_KEY (32+ characters)")
	}
	var creds credentials.TransportCredentials = insecure.NewCredentials()
	if target.Scheme == "https" {
		config := &tls.Config{MinVersion: tls.VersionTLS12}
		if file := os.Getenv("WORKER_CA_FILE"); file != "" {
			data, err := os.ReadFile(file)
			if err != nil {
				log.Fatal(err)
			}
			config.RootCAs = x509.NewCertPool()
			if !config.RootCAs.AppendCertsFromPEM(data) {
				log.Fatal("invalid WORKER_CA_FILE")
			}
		}
		creds = credentials.NewTLS(config)
		if target.Port() == "" {
			target.Host += ":443"
		}
	}
	conn, err := grpc.NewClient(target.Host, grpc.WithTransportCredentials(creds))
	if err != nil {
		log.Fatal(err)
	}
	defer conn.Close()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ctx = metadata.AppendToOutgoingContext(ctx, "authorization", "Bearer "+key)
	if err = serve(ctx, wire.NewRenderClient(conn)); err != nil {
		log.Fatal(err)
	}
}

func serve(ctx context.Context, client wire.RenderClient) error {
	worker := &wire.Worker{Id: rand.Text()}
	var current atomic.Pointer[wire.Job]
	var cancel context.CancelFunc
	var done <-chan error
	report := func(ctx context.Context, out *wire.Output) error {
		var err error
		for i := 0; i < 3; i++ {
			deadline, finish := context.WithTimeout(ctx, 1500*time.Millisecond)
			_, err = client.Report(deadline, out)
			finish()
			if err == nil || ctx.Err() != nil {
				break
			}
			time.Sleep(time.Millisecond * 150)
		}
		return err
	}
	stop := func() {
		if done != nil {
			cancel()
			<-done
			done = nil
			current.Store(nil)
		}
	}
	defer stop()
	tick := time.NewTicker(300 * time.Millisecond)
	defer tick.Stop()
	last := time.Now()
	var previous string
	for {
		select {
		case <-ctx.Done():
			return nil
		case err := <-done:
			job := current.Load()
			cancel()
			done = nil
			current.Store(nil)
			log.Printf("renderer ended: %v", err)
			report(ctx, &wire.Output{Id: job.Id, Lease: job.Lease, Failure: "render_failed"})
		case <-tick.C:
			deadline, finish := context.WithTimeout(ctx, time.Second)
			job, err := client.Poll(deadline, worker)
			finish()
			if err != nil {
				if time.Since(last) > 5*time.Second {
					stop()
					last = time.Now()
					log.Printf("waiting for coordinator: %v", err)
				}
				continue
			}
			last = time.Now()
			if old := current.Load(); old != nil && old.Lease != job.Lease {
				stop()
			}
			if job.Id == "" {
				continue
			}
			if done != nil {
				current.Store(job)
				continue
			}
			if previous == job.Lease {
				continue
			}
			previous = job.Lease
			current.Store(job)
			fmt.Printf("Rendering %s\n", job.Id)
			done, cancel = start(ctx, &current, report)
		}
	}
}

func start(ctx context.Context, job *atomic.Pointer[wire.Job], sink render.Sink) (<-chan error, context.CancelFunc) {
	run, cancel := context.WithCancel(ctx)
	result := make(chan error, 1)
	go func() {
		defer cancel()
		result <- render.Run(run, job, sink)
	}()
	return result, cancel
}
