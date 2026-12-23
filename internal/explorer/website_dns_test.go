package explorer

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
	"time"
)

func TestFilteredWebsite(t *testing.T) {
	reader := newSiteReader()
	reader.filter = newFamilyClient()
	reader.resolve = func(context.Context, string, string) ([]netip.Addr, error) {
		t.Fatal("unfiltered fallback")
		return nil, nil
	}
	const ip = "93.184.216.34"
	const answer = `{"type":1,"data":"93.184.216.34"}`
	ipv4, ipv6 := answer, ""
	requests, handshakes := 0, 0
	reader.filter.Transport = mockSource(func(req *http.Request) (*http.Response, error) {
		requests++
		if req.Method != "GET" || req.Header.Get("Accept") != "application/dns-json" || req.URL.Scheme != "https" || req.URL.Host != "family.cloudflare-dns.com" || req.URL.Path != "/dns-query" || req.URL.Query().Get("name") != "example.com" {
			t.Fatal(req.URL)
		}
		kind, data := 1, ipv4
		if req.URL.Query().Get("type") == "AAAA" {
			kind, data = 28, ipv6
		}
		body := fmt.Sprintf(`{"Status":0,"Question":[{"name":"example.com.","type":%d}],"Answer":[%s]}`, kind, data)
		status := 200
		switch data {
		case "broken":
			body = "{}"
		case "unavailable":
			status = 503
		case "redirect":
			status = 302
		case "timeout":
			return nil, context.DeadlineExceeded
		}
		return &http.Response{StatusCode: status, Header: http.Header{"Location": {"https://other.example/"}}, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	reader.handshake = func(_ context.Context, host string, addr netip.Addr) (tls.ConnectionState, error) {
		handshakes++
		if addr.String() != ip || host != "example.com" || requests != 2 {
			t.Fatalf("unexpected dial %s %s after %d queries", host, addr, requests)
		}
		cert := &x509.Certificate{Raw: []byte("cert"), NotAfter: time.Now().Add(time.Hour)}
		return tls.ConnectionState{PeerCertificates: []*x509.Certificate{cert}, VerifiedChains: [][]*x509.Certificate{{cert}}}, nil
	}
	lookup := func(status int) string {
		t.Helper()
		w := httptest.NewRecorder()
		reader.ServeHTTP(w, siteRequest(`{"Host":"example.com"}`))
		if w.Code != status {
			t.Fatalf("got %d expected %d: %s", w.Code, status, w.Body)
		}
		return w.Body.String()
	}
	lookup(200)
	if body := lookup(200); !strings.Contains(body, `"Cached":true`) || requests != 4 || handshakes != 1 {
		t.Fatal(body)
	}
	ipv4 = `{"type":1,"data":"0.0.0.0"}`
	if body := lookup(403); strings.Contains(body, `"Certificate"`) {
		t.Fatal("returned blocked cached chain")
	}
	delete(reader.cache, "example.com")
	ipv4 = answer
	for _, ipv6 = range []string{`{"type":28,"data":"::"}`, `{"type":28,"data":"fd00::1"}`, `{"type":28,"data":"::ffff:127.0.0.1"}`} {
		lookup(403)
	}
	for _, ipv6 = range []string{"broken", "unavailable", "redirect", "timeout"} {
		lookup(503)
	}
	if handshakes != 1 {
		t.Fatal("dialed after failed filtering")
	}
}
