package explorer

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

func TestStartupIndex(t *testing.T) { synctest.Test(t, testStartupIndex) }
func testStartupIndex(t *testing.T) {
	usable := usableLogs(packagedDirectory())
	var tiled, classic ctLog
	for _, l := range usable {
		if l.Monitor != "" {
			tiled = l
		} else {
			classic = l
		}
	}
	if tiled.Name == "" || classic.Name == "" {
		t.Fatal("missing test logs")
	}
	stale := classic
	stale.State = map[string]json.RawMessage{"retired": json.RawMessage("{}")}
	// A new or changed identity cannot introduce an outbound destination.
	fake := classic
	fake.ID = "unknown"
	fake.URL = "https://invalid.invalid/"
	var d ctDirectory
	d.All = true
	d.Operators = packagedDirectory().Operators[:1]
	d.Operators[0].Logs = []ctLog{stale, fake, tiled}
	d.Operators[0].Tiled = nil
	if got := usableLogs(d); len(got) != 1 || got[0].Name != tiled.Name {
		t.Fatal(got)
	}
	d.Operators[0].Logs = append(d.Operators[0].Logs, classic)
	directoryBytes, _ := json.Marshal(d)
	saved := client.Transport
	defer func() { client.Transport = saved }()
	record := append(make([]byte, 10), 0, 0, 1, 42, 0, 0)
	tile := bytes.Repeat(append(record, 0, 0), 256)
	single, _ := json.Marshal(map[string]any{"entries": []any{map[string]any{"leaf_input": append([]byte{0, 0}, record...), "extra_data": []byte{0, 0, 0}}}})
	client.Transport = mockSource(func(req *http.Request) (*http.Response, error) {
		var body []byte
		switch url := req.URL.String(); {
		case url == listURL:
			body = directoryBytes
		case strings.HasSuffix(url, "checkpoint"):
			body = []byte("origin\n600\nroot\n")
		case strings.HasSuffix(url, "tile/data/001"):
			body = tile
		case strings.HasSuffix(url, "get-sth"):
			body = []byte(`{"tree_size":2}`)
		case strings.HasSuffix(url, "start=0&end=1") || strings.HasSuffix(url, "start=1&end=1"):
			body = single
		default:
			t.Errorf("unexpected request %s", url)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(body))}, nil
	})
	var s startupSnapshot
	s.run(context.Background(), 256)
	if s.records != 258 || s.failed != 0 || s.done != 2 || s.running {
		t.Fatal(s.records, s.failed, s.done)
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest("GET", "/ct-api/index?after=0", nil))
	var data struct {
		Pages []struct {
			ID   string
			Rows []entry
		}
		Heads map[string]observedHead
		Next  int
	}
	if err := json.Unmarshal(w.Body.Bytes(), &data); err != nil || data.Next != 3 {
		t.Fatal(err, data.Next)
	}
	if data.Heads[tiled.ID].Size != 600 || data.Heads[classic.ID].Size != 2 || data.Heads[tiled.ID].At <= 0 {
		t.Fatalf("missing exact observations: %+v", data.Heads)
	}
	for _, page := range data.Pages {
		if page.ID == tiled.ID && (page.Rows[0].Index != 256 || page.Rows[255].Index != 511) {
			t.Fatal("wrong tile")
		}
		for _, r := range page.Rows {
			if r.Leaf != nil || r.DER != nil || r.LeafHash == "" {
				t.Fatal("metadata only")
			}
		}
	}
	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest("GET", "/ct-api/index?after=-1", nil))
	if w.Code != 400 {
		t.Fatal(w.Code)
	}

	// Exercise scheduled collection against the same two operators and frames.
	var collector hostedCollector
	poll := func() *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "http://container/internal/collect", nil)
		r.Header.Set("X-CT-Job", "1800000000000")
		w := httptest.NewRecorder()
		collector.ServeHTTP(w, r)
		return w
	}
	if w := poll(); w.Code != 202 {
		t.Fatal(w.Code)
	}
	time.Sleep(time.Minute)
	w = poll()
	var batch struct {
		Records, Failed int
		Pages           []struct {
			ID   string
			Rows []entry
		}
	}
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &batch) != nil || batch.Records != 34 || batch.Failed != 0 {
		t.Fatalf("scheduled batch: status=%d records=%d failed=%d", w.Code, batch.Records, batch.Failed)
	}
	for _, page := range batch.Pages {
		if page.ID == tiled.ID && (len(page.Rows) != 32 || page.Rows[0].Index != 480) {
			t.Fatal("expected newest 32 entries of a completed tile")
		}
		for _, row := range page.Rows {
			if row.DER != nil || row.Leaf != nil {
				t.Fatal("raw bytes in scheduled batch")
			}
		}
	}
}

func TestIndexPacing(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		saved := client.Transport
		defer func() { client.Transport = saved }()
		limiter := newIndexLimiter()
		a, b := operatorReader{limiter: limiter}, operatorReader{limiter: limiter}
		var times []time.Duration
		start := time.Now()
		client.Transport = mockSource(func(req *http.Request) (*http.Response, error) {
			times = append(times, time.Since(start))
			res := &http.Response{StatusCode: 200, Body: http.NoBody, Header: http.Header{}}
			if len(times) == 3 {
				res.StatusCode = 429
				res.Header.Set("Retry-After", "9")
			}
			return res, nil
		})
		for _, reader := range []*operatorReader{&a, &b, &a, &a} {
			if _, err := reader.fetch(t.Context(), listURL); err != nil {
				t.Fatal(err)
			}
		}
		for i, want := range []time.Duration{0, 500 * time.Millisecond, 2 * time.Second, 11 * time.Second, 13 * time.Second} {
			if times[i] != want {
				t.Fatal(times)
			}
		}
		calls := 0
		client.Transport = mockSource(func(*http.Request) (*http.Response, error) {
			calls++
			return &http.Response{StatusCode: 429, Body: http.NoBody}, nil
		})
		if _, err := b.fetch(t.Context(), listURL); err == nil || calls != 3 {
			t.Fatal(err, calls)
		}
		if cooldown(time.Now().UTC().Add(time.Minute).Format(http.TimeFormat), 0) != time.Minute-500*time.Millisecond {
			t.Fatal("HTTP date ignored")
		}
		ctx, cancel := context.WithCancel(t.Context())
		cancel()
		if _, err := b.fetch(ctx, listURL); err != context.Canceled || calls != 3 {
			t.Fatal(err, calls)
		}
	})
}
