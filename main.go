package main

import (
	"context"
	"embed"
	"encoding/json"
	"flag"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strings"
	"time"
)

//go:embed web/*.html web/ct*.js web/ct.css web/ct-mark.svg
var assets embed.FS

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
		result, err := verifyBundle(file, lookupLogs())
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
	if *depth > 0 && os.Getenv("CT_TLS_ONLY") != "true" {
		startupIndex.running = true
		go startupIndex.run(context.Background(), *depth)
	}
	server := &http.Server{
		Handler: ctExplorerHandler(), ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout: 30 * time.Second, WriteTimeout: 90 * time.Second, IdleTimeout: 60 * time.Second,
	}
	log.Fatal(server.Serve(listener))
}

// The Worker validates the public URL and connects to the internal container
// hostname. Never infer hosted mode from a browser-supplied forwarding header.
func allowedBrowserRequest(r *http.Request, hosted bool) bool {
	expected := "http://" + r.Host
	if hosted {
		if r.Host != "container" && r.Host != "container:8080" {
			return false
		}
		expected = "https://ct-explorer.app"
	} else {
		host, _, err := net.SplitHostPort(r.Host)
		if err != nil {
			host = r.Host
		}
		if host != "localhost" && host != "127.0.0.1" {
			return false
		}
	}
	origin, site := r.Header.Get("Origin"), r.Header.Get("Sec-Fetch-Site")
	if origin != "" && origin != expected {
		return false
	}
	if (r.URL.Path == "/ct-api/locate" || r.URL.Path == "/ct-api/evidence" || r.URL.Path == "/ct-api/website" || hosted && r.Method == http.MethodPost) && origin != expected {
		return false
	}
	return site == "" || site == "same-origin" || site == "none"
}

func ctExplorerHandler() http.Handler {
	hosted := os.Getenv("CT_HOSTED") == "true"
	handler := explorerRoutes(hosted)
	if hosted {
		return observeAPI(handler, hostedLog)
	}
	return handler
}

func explorerRoutes(hosted bool) http.Handler {
	sites := newSiteReader()
	if hosted && os.Getenv("CT_TLS_ONLY") == "true" {
		sites.filter = newFamilyClient()
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodHead && r.URL.Path == "/" {
				return
			}
			if r.URL.Path != "/ct-api/website" || !allowedBrowserRequest(r, true) {
				http.NotFound(w, r)
				return
			}
			sites.ServeHTTP(w, r)
		})
	}
	collector := new(hostedCollector)
	history := newIndexLimiter()
	slots := make(chan struct{}, 12)
	imports := make(chan struct{}, 2)
	ui, err := fs.Sub(assets, "web")
	if err != nil {
		panic(err)
	}
	files := http.FileServerFS(ui)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		script := "script-src 'self';"
		if hosted {
			script = "script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com;"
		}
		w.Header().Set("Content-Security-Policy", "default-src 'none'; "+script+" style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-CT-Build", buildRevision)
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if hosted && r.URL.Path == "/internal/backfill" && os.Getenv("CT_TLS_ONLY") != "true" {
			history.serveBackfill(w, r)
			return
		}
		if hosted && r.URL.Path == "/internal/collect" {
			collector.ServeHTTP(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/ct-api/") {
			if !allowedBrowserRequest(r, hosted) {
				http.Error(w, "Use the same CT Explorer origin.", http.StatusForbidden)
				return
			}
			if hosted {
				pool := slots
				if r.URL.Path == "/ct-api/decode" || r.URL.Path == "/ct-api/evidence" {
					pool = imports
				}
				select {
				case pool <- struct{}{}:
					defer func() { <-pool }()
				default:
					w.Header().Set("Retry-After", "2")
					http.Error(w, "CT Explorer is busy. Try again shortly.", http.StatusTooManyRequests)
					return
				}
			}
			if r.URL.Path == "/ct-api/decode" {
				serveDecode(w, r)
				return
			}
			if r.URL.Path == "/ct-api/website" {
				peer, err := netip.ParseAddrPort(r.RemoteAddr)
				if hosted || err != nil || !peer.Addr().Unmap().IsLoopback() {
					http.NotFound(w, r)
					return
				}
				sites.ServeHTTP(w, r)
				return
			}
			if r.URL.Path == "/ct-api/evidence" {
				serveEvidence(w, r)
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
