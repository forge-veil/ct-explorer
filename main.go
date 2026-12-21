package main

import (
	"context"
	"embed"
	"flag"
	"io/fs"
	"log"
	"net"
	"net/http"
	"strings"
)

//go:embed web/*.html web/ct*.js web/ct.css web/ct-mark.svg
var assets embed.FS

func main() {
	depth := flag.Int("ct-depth", 256, "recent entries per usable CT log at startup (0 disables, maximum 4096)")
	flag.Parse()
	if *depth < 0 || *depth > 4096 {
		log.Fatal("ct-depth must be 0–4096")
	}
	listener, err := net.Listen("tcp", "127.0.0.1:8080")
	if err != nil {
		log.Fatal(err)
	}
	log.Println("CT Explorer at http://127.0.0.1:8080")
	if *depth > 0 {
		startupIndex.running = true
		go startupIndex.run(context.Background(), *depth)
	}
	log.Fatal(http.Serve(listener, ctExplorerHandler()))
}

func ctExplorerHandler() http.Handler {
	ui, err := fs.Sub(assets, "web")
	if err != nil {
		panic(err)
	}
	files := http.FileServerFS(ui)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if strings.HasPrefix(r.URL.Path, "/ct-api/") {
			// Restrict browser access to the loopback UI, including read-only log requests.
			host, _, err := net.SplitHostPort(r.Host)
			if err != nil {
				host = r.Host
			}
			origin, site := r.Header.Get("Origin"), r.Header.Get("Sec-Fetch-Site")
			if (host != "localhost" && host != "127.0.0.1") || (origin != "" && origin != "http://"+r.Host) || (site != "" && site != "same-origin" && site != "none") {
				http.Error(w, "Local requests only.", http.StatusForbidden)
				return
			}
			if r.URL.Path == "/ct-api/decode" {
				serveDecode(w, r)
				return
			}
			if r.URL.Path == "/ct-api/locate" {
				serveLocate(w, r)
				return
			}
			if r.URL.Path == "/ct-api/index" {
				startupIndex.ServeHTTP(w, r)
				return
			}
			serveCT(w, r)
			return
		}
		files.ServeHTTP(w, r)
	})
}
