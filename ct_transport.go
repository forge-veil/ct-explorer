package main

import (
	"errors"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"

	"golang.org/x/mod/sumdb/tlog"
)

// Only the packaged directory defines a read prefix. Live lists can change
// eligibility but cannot grant a new destination, including on shared hosts.
type ctTransport struct {
	prefixes map[string][]string
	next     http.RoundTripper
}

func newCTClient() *http.Client {
	prefixes := make(map[string][]string)
	for _, op := range packagedDirectory().Operators {
		for _, l := range append(op.Logs, op.Tiled...) {
			base := l.Monitor
			if base == "" {
				base = l.URL + "ct/v1/"
			}
			u, err := url.Parse(base)
			if err != nil || u.Scheme != "https" || u.Host != u.Hostname() || u.Host == "" || u.User != nil || !strings.HasSuffix(u.Path, "/") {
				panic("invalid bundled CT endpoint")
			}
			prefixes[u.Host] = append(prefixes[u.Host], u.Path)
		}
	}
	transport := ctNetwork()
	return &http.Client{Transport: ctTransport{prefixes, transport}, Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

var errCTDestination = errors.New("CT destination blocked")

func (t ctTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	u := req.URL
	if req.Method != http.MethodGet || u.Scheme != "https" || u.User != nil || (req.Host != "" && req.Host != u.Host) || u.Fragment != "" || u.EscapedPath() != u.Path || path.Clean(u.Path) != u.Path || strings.Contains(u.Path, "\\") {
		return nil, errCTDestination
	}
	if u.String() == listURL || u.String() == appleListURL {
		return t.next.RoundTrip(req)
	}
	for _, prefix := range t.prefixes[u.Host] {
		if strings.HasPrefix(u.Path, prefix) {
			suffix := strings.TrimPrefix(u.Path, prefix)
			if strings.HasSuffix(prefix, "/ct/v1/") {
				switch suffix {
				case "get-sth", "get-proof-by-hash", "get-entries":
					return t.next.RoundTrip(req)
				}
				continue
			}
			if u.RawQuery != "" {
				continue
			}
			if suffix == "checkpoint" {
				return t.next.RoundTrip(req)
			}
			if name, ok := strings.CutPrefix(suffix, "tile/"); ok {
				if tile, err := tlog.ParseTilePath("tile/8/" + name); err == nil && tile.L <= 5 {
					return t.next.RoundTrip(req)
				}
			}
		}
	}
	return nil, errCTDestination
}
