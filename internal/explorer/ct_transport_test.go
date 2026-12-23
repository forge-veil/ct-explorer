package explorer

import (
	"ct-explorer/internal/egress"

	"errors"
	"io"
	"net/http"

	"strings"
	"testing"
)

func TestCTNetworkBoundary(t *testing.T) {
	c := newCTClient()
	tr := c.Transport.(ctTransport)
	if tr.next.(*http.Transport).Proxy != nil {
		t.Fatal("environment proxy enabled")
	}
	calls := 0
	tr.next = mockSource(func(r *http.Request) (*http.Response, error) {
		calls++
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(""))}, nil
	})
	c.Transport = tr
	check := func(endpoint string, allow bool) {
		t.Helper()
		n := calls
		res, err := c.Get(endpoint)
		if res != nil {
			res.Body.Close()
		}
		if allow && (err != nil || calls != n+1) || !allow && (!errors.Is(err, egress.ErrDestination) || calls != n) {
			t.Fatalf("unexpected access to %s: %v", endpoint, err)
		}
	}
	for _, head := range sources {
		check(head, true)
		if head == listURL || head == appleListURL {
			continue
		}
		url, _, ok := entryURL(head, "1234567")
		if !ok {
			t.Fatal(head)
		}
		check(url, true)
		if base, ok := strings.CutSuffix(head, "checkpoint"); ok {
			check(base+"tile/0/x123/446.p/12", true)
		} else {
			check(strings.TrimSuffix(head, "get-sth")+"get-proof-by-hash?hash=abc%2Fdef&tree_size=123", true)
		}
	}
	for _, endpoint := range []string{
		appleListURL + "?url=bad", "https://valid.apple.com/other",
		"https://example.org/ct/v1/get-sth", "https://www.gstatic.com/other", "https://storage.googleapis.com/other/tile/0/000",
		"https://ct.googleapis.com/logs/us1/argon2026h2/ct/v1/../get-sth",
		"https://ct.googleapis.com/logs/us1/argon2026h2/ct/v1/%2e%2e/get-sth",
		"https://ct.googleapis.com/logs/us1/argon2026h2/ct/v1/add-chain",
		"http://ct.googleapis.com/logs/us1/argon2026h2/ct/v1/get-sth",
		"https://ct.googleapis.com:444/logs/us1/argon2026h2/ct/v1/get-sth",
	} {
		check(endpoint, false)
	}
	calls = 0
	tr.next = mockSource(func(r *http.Request) (*http.Response, error) {
		calls++
		return &http.Response{StatusCode: 302, Header: http.Header{"Location": []string{sources["/ct-api/head/google_argon2026h2"]}}, Body: io.NopCloser(strings.NewReader(""))}, nil
	})
	c.Transport = tr
	res, err := c.Get(listURL)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if calls != 1 || res.StatusCode != 302 {
		t.Fatal("redirect followed")
	}
}
