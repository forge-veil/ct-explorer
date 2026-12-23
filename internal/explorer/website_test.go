package explorer

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
	"time"
)

func siteRequest(body string) *http.Request {
	req := httptest.NewRequest("POST", "http://localhost:8080/ct-api/website", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://localhost:8080")
	req.RemoteAddr = "127.0.0.1:12000"
	return req
}
func TestWebsiteReader(t *testing.T) {
	reader := newSiteReader()
	calls := 0
	ip := netip.MustParseAddr("93.184.216.34")
	answers := []netip.Addr{ip}
	reader.resolve = func(ctx context.Context, network, host string) ([]netip.Addr, error) {
		if network != "ip" || host != "example.com." {
			t.Fatalf("unexpected DNS request %s %s", network, host)
		}
		if _, ok := ctx.Deadline(); !ok {
			t.Fatal("missing deadline")
		}
		return answers, nil
	}
	leaf := &x509.Certificate{Raw: []byte("leaf"), NotAfter: time.Now().Add(time.Hour)}
	ca := &x509.Certificate{Raw: []byte("issuer"), NotAfter: leaf.NotAfter}
	root := &x509.Certificate{Raw: []byte("root"), NotAfter: leaf.NotAfter}
	reader.handshake = func(ctx context.Context, host string, destination netip.Addr) (tls.ConnectionState, error) {
		calls++
		if host != "example.com" || destination != ip {
			t.Fatal("unexpected TLS destination")
		}
		return tls.ConnectionState{PeerCertificates: []*x509.Certificate{leaf, ca}, VerifiedChains: [][]*x509.Certificate{{leaf, ca, root}}}, nil
	}
	send := func(body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		reader.ServeHTTP(w, siteRequest(body))
		return w
	}
	for _, name := range []string{"https://example.com", "user@example.com", "example.com/path", "example.com:443", "127.0.0.1", "::1", "localhost", "foo.local", "a..com", "ct-explorer.app", "0x7f.0x1"} {
		if send(`{"Host":"`+name+`"}`).Code != 400 {
			t.Fatal(name)
		}
	}
	const body = `{"Host":"Example.COM"}`
	if send(`{"Host":"example.com","Port":443}`).Code != 400 {
		t.Fatal("accepted extra fields")
	}
	for _, blocked := range []string{"10.0.0.1", "::1", "::ffff:169.254.169.254", "fd00::1", "192.168.1.1"} {
		answers = []netip.Addr{ip, netip.MustParseAddr(blocked)}
		blockedResponse := send(body)
		if blockedResponse.Code != 502 || calls != 0 || !strings.Contains(blockedResponse.Body.String(), "Blocked") || strings.Contains(blockedResponse.Body.String(), blocked) {
			t.Fatal("mixed DNS answers reached TLS")
		}
	}
	answers = []netip.Addr{ip}
	var result struct {
		siteChain
		Cached bool
		Calls  []lookupCall
	}
	w := send(body)
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &result) != nil || len(result.Subjects) != 2 || len(result.Certificates) != 2 || result.TrustAnchor == nil || result.TrustAnchor.Fingerprint != describeCertificate(root).Fingerprint || strings.Count(string(result.Certificate), "BEGIN CERTIFICATE") != 2 {
		t.Fatal(w.Body.String())
	}
	if result.Cached || len(result.Calls) != 2 || result.Calls[0].Method != "DNS" || result.Calls[1].Target != "example.com:443" || result.Calls[1].Status != "Verified" {
		t.Fatalf("unexpected website timings: %+v", result.Calls)
	}
	cached := send(body)
	if cached.Code != 200 || calls != 1 || json.Unmarshal(cached.Body.Bytes(), &result) != nil || !result.Cached || len(result.Calls) != 0 {
		t.Fatal("cache miss")
	}
	reader.cache["example.com"] = siteChain{expires: time.Now().Add(-time.Minute)}
	if send(body).Code != 200 || calls != 2 {
		t.Fatal("expired cache served")
	}
}
func TestWebsiteIsolation(t *testing.T) {
	t.Setenv("CT_HOSTED", "false")
	app := NewHandler(0, "local")
	check := func(h http.Handler, r *http.Request, want int) {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s: got %d, want %d", r.URL, w.Code, want)
		}
	}
	req := siteRequest("{}")
	req.Header.Del("Origin")
	check(app, req, 403)
	req = siteRequest("{}")
	req.RemoteAddr = "192.0.2.1:80"
	check(app, req, 404)
	t.Setenv("CT_HOSTED", "true")
	t.Setenv("CT_TLS_ONLY", "false")
	req = siteRequest("{}")
	req.Host = "container"
	req.Header.Set("Origin", "https://ct-explorer.app")
	check(NewHandler(0, "local"), req, 404)
	t.Setenv("CT_TLS_ONLY", "true")
	isolated := NewHandler(0, "local")
	check(isolated, req, 400)
	check(isolated, httptest.NewRequest("GET", "http://container/ct-api/index", nil), 404)
	check(isolated, httptest.NewRequest("HEAD", "http://container/", nil), 200)
}

func TestWebsiteLiveTrace(t *testing.T) {
	reader := newSiteReader()
	req := siteRequest(`{"Host":"example.com"}`)
	req.Header.Set("Accept", "application/x-ndjson")
	response := httptest.NewRecorder()
	reader.resolve = func(context.Context, string, string) ([]netip.Addr, error) {
		if !response.Flushed || !strings.Contains(response.Body.String(), `"Status":"Running"`) {
			t.Fatal("no progress before DNS")
		}
		return []netip.Addr{netip.MustParseAddr("127.0.0.1")}, nil
	}
	reader.ServeHTTP(response, req)
	if response.Header().Get("Content-Type") != "application/x-ndjson" {
		t.Fatal(response.Header())
	}
	frames := strings.Split(strings.TrimSpace(response.Body.String()), "\n")
	if len(frames) != 3 || !strings.Contains(frames[1], `"Status":"Blocked"`) || !strings.Contains(frames[2], `"Error":`) || strings.Contains(response.Body.String(), "127.0.0.1") {
		t.Fatal(frames)
	}
}
