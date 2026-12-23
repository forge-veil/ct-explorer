package main

import (
	"encoding/json"
	"flag"
	"log"
	"net"
	"net/http"
	"os"
	"time"

	"ct-explorer/internal/explorer"
)

var buildRevision = "local"

func main() {
	listen := flag.String("listen", "127.0.0.1:8080", "HTTP listen address (host:port)")
	depth := flag.Int("ct-depth", 256, "recent entries per usable CT log at startup (0 disables, maximum 4096)")
	verify := flag.String("verify-evidence", "", "Verify a CT Explorer proof bundle offline and exit")
	flag.Parse()
	if *verify != "" {
		file, err := os.Open(*verify)
		if err != nil {
			log.Fatal(err)
		}
		defer file.Close()
		result, err := explorer.VerifyEvidence(file)
		if err != nil {
			log.Fatal(err)
		}
		if err := json.NewEncoder(os.Stdout).Encode(result); err != nil {
			log.Fatal(err)
		}
		return
	}
	if *depth < 0 || *depth > 4096 {
		log.Fatal("ct-depth must be 0–4096")
	}
	listener, err := net.Listen("tcp", *listen)
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("CT Explorer at http://%s", listener.Addr())
	server := &http.Server{
		Handler: explorer.NewHandler(*depth, buildRevision), ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout: 30 * time.Second, WriteTimeout: 90 * time.Second, IdleTimeout: 60 * time.Second,
	}
	log.Fatal(server.Serve(listener))
}
