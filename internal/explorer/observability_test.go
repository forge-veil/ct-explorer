package explorer

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
	"time"
)

func TestLookupTelemetry(t *testing.T) {
	var events bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&events, nil))
	const group = "bb9c54b3-38c9-4d01-b662-156eb468fb0b"
	const request = "f86c9558-e652-48e3-bb12-50fc25960cee"
	send := func(handler http.Handler, r *http.Request) *httptest.ResponseRecorder {
		r.Header.Set("X-CT-Request-ID", request)
		r.Header.Set("X-CT-Lookup-ID", group)
		r.Header.Set("Accept", "application/x-ndjson")
		r.Header.Set("X-Website-Token", "sensitive")
		w := httptest.NewRecorder()
		observeAPI(handler, logger).ServeHTTP(w, r)
		return w
	}
	reader := newSiteReader()
	reader.resolve = func(context.Context, string, string) ([]netip.Addr, error) {
		return []netip.Addr{netip.MustParseAddr("10.0.0.1")}, nil
	}
	reader.filter = newFamilyClient()
	reader.filter.Transport = mockSource(func(r *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"Status":0,"Question":[{"name":"sensitive.com","type":1}],"Answer":[{"type":1,"data":"0.0.0.0"}]}`))}, nil
	})
	w := send(reader, siteRequest(`{"Host":"sensitive.com"}`))
	if !w.Flushed || w.Code != 200 || !strings.Contains(w.Body.String(), "blocked") {
		t.Fatal(w.Body)
	}
	reader.filter = nil
	reader.cache["sensitive.com"] = siteChain{expires: time.Now().Add(time.Minute), Certificate: []byte("sensitive")}
	send(reader, siteRequest(`{"Host":"sensitive.com"}`))

	var log ctLog
	for _, candidate := range lookupLogs() {
		if candidate.Monitor == "" {
			log = candidate
			break
		}
	}
	old := client.Transport
	defer func() { client.Transport = old }()
	client.Transport = mockSource(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 429, Body: io.NopCloser(strings.NewReader("sensitive"))}, nil
	})
	payload, _ := json.Marshal(locateRequest{LogID: log.ID, Hash: strings.Repeat("ab", 32)})
	r := httptest.NewRequest("POST", "/ct-api/locate?key=sensitive", bytes.NewReader(payload))
	r.Header.Set("Content-Type", "application/json")
	send(http.HandlerFunc(serveLocate), r)
	for _, value := range []string{"sensitive", "10.0.0.1", strings.Repeat("ab", 32), "https://", "c2Vuc2l0aXZl"} {
		if strings.Contains(events.String(), value) {
			t.Fatalf("logged private data: %s", value)
		}
	}
	seen := map[string]bool{}
	for _, line := range bytes.Split(bytes.TrimSpace(events.Bytes()), []byte("\n")) {
		var event map[string]any
		if err := json.Unmarshal(line, &event); err != nil {
			t.Fatal(err)
		}
		if event["requestId"] != request || event["lookupId"] != group || event["durationMs"] == nil {
			t.Fatal(event)
		}
		name := event["event"].(string)
		seen[name] = true
		switch name {
		case "website.completed":
			if event["cached"] != true {
				t.Fatal(event)
			}
		case "proof.failed":
			if event["reason"] != "upstream" {
				t.Fatal(event)
			}
		case "lookup.completed":
			if event["outcome"] != "unverified" {
				t.Fatal(event)
			}
		}
	}
	for _, event := range []string{"container.response", "website.blocked", "website.completed", "lookup.call", "proof.failed", "lookup.completed"} {
		if !seen[event] {
			t.Error("missing", event)
		}
	}
}
