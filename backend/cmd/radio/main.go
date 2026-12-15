// Command radio serves the local receiver prototype independently of Station.
package main

import (
	"flag"
	"log"
	"net"
	"net/http"
	"os"
	"time"

	"github.com/shanth1/podcaster/station/internal/radio"
)

func main() {
	port := flag.String("port", "8091", "local HTTP port")
	web := flag.String("web", "bin/radio-web", "Radio web build")
	flag.Parse()

	handler, err := radio.New(os.DirFS(*web))
	if err != nil {
		log.Fatal(err)
	}
	listener, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", *port))
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("Radio demo · http://%s/", listener.Addr())
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: time.Minute}
	log.Fatal(server.Serve(listener))
}
