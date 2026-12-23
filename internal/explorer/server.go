package explorer

import (
	"context"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strings"

	"ct-explorer/web"
)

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

// NewHandler prepares the application once at startup. A depth of zero
// disables background collection.
func NewHandler(depth int, buildRevision string) http.Handler {
	if depth > 0 && os.Getenv("CT_TLS_ONLY") != "true" {
		startupIndex.running = true
		go startupIndex.run(context.Background(), depth)
	}
	hosted := os.Getenv("CT_HOSTED") == "true"
	handler := explorerRoutes(hosted, buildRevision)
	if hosted {
		return observeAPI(handler, hostedLog)
	}
	return handler
}

func explorerRoutes(hosted bool, buildRevision string) http.Handler {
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
	files := http.FileServerFS(web.Files)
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
