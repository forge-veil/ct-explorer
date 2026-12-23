package explorer

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type mockSource func(*http.Request) (*http.Response, error)

func (f mockSource) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestCT(t *testing.T) {
	if len(sources) != 168 {
		t.Fatal(len(sources))
	}
	old := client.Transport
	defer func() { client.Transport = old }()
	for _, tc := range []struct {
		path, suffix string
		status       int
	}{
		{"/ct-api/apple-list", "/current_log_list.json", 200},
		{"/ct-api/list", "/all_logs_list.json", 200},
		{"/ct-api/head/google_argon2026h2", "/ct/v1/get-sth", 200},
		{"/ct-api/head/google_parcelyard2026h2", "/checkpoint", 200},
		{"/ct-api/head/http://example.org", "", 404},
	} {
		client.Transport = mockSource(func(r *http.Request) (*http.Response, error) {
			if tc.suffix == "" || r.URL.Scheme != "https" || !strings.HasSuffix(r.URL.Path, tc.suffix) {
				t.Fatal(r.URL)
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("sample"))}, nil
		})
		w := httptest.NewRecorder()
		serveCT(w, httptest.NewRequest("GET", tc.path, nil))
		if w.Code != tc.status || (w.Code == 200 && w.Body.String() != "sample") {
			t.Errorf("%s: %d", tc.path, w.Code)
		}
	}
}

func TestEntryPageHandler(t *testing.T) {
	old := client.Transport
	defer func() { client.Transport = old }()
	leaf := make([]byte, 12)
	leaf = append(leaf, 0, 0, 1, 42, 0, 0)
	item := map[string]any{"leaf_input": leaf, "extra_data": []byte{0, 0, 0}}
	raw, _ := json.Marshal(map[string]any{"entries": []any{item, item}})
	client.Transport = mockSource(func(req *http.Request) (*http.Response, error) {
		if req.URL.RawQuery != "start=32&end=63" {
			t.Fatal(req.URL)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(raw))}, nil
	})
	const path = "/ct-api/entry/google_argon2026h2?index=32&count="
	w := httptest.NewRecorder()
	serveCT(w, httptest.NewRequest("GET", path+"32", nil))
	var records []entry
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &records) != nil || len(records) != 2 || records[0].Index != 32 || records[1].Index != 33 {
		t.Fatal(w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	serveCT(w, httptest.NewRequest("GET", path+"33", nil))
	if w.Code != 400 {
		t.Fatal(w.Code)
	}
}

func TestArgonFirstEntryThroughServer(t *testing.T) {
	old := client.Transport
	defer func() { client.Transport = old }()
	client.Transport = mockSource(func(req *http.Request) (*http.Response, error) {
		if got := req.URL.String(); got != "https://ct.googleapis.com/logs/us1/argon2026h2/ct/v1/get-entries?start=0&end=0" {
			t.Fatal(got)
		}
		leaf := append(make([]byte, 12), 0, 0, 1, 42, 0, 0)
		data, _ := json.Marshal(map[string]any{"entries": []any{map[string]any{"leaf_input": leaf, "extra_data": []byte{0, 0, 0}}}})
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(data))}, nil
	})
	w := httptest.NewRecorder()
	NewHandler(0, "local").ServeHTTP(w, httptest.NewRequest("GET", "http://localhost:8080/ct-api/entry/google_argon2026h2?index=0", nil))
	var result entry
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Index != 0 || result.Kind != "Certificate" {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestCTExplorerHome(t *testing.T) {
	handler := NewHandler(0, "local")
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, httptest.NewRequest("GET", "/", nil))
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "<title>CT Explorer · Certificate Transparency</title>") {
		t.Fatal("expected the CT explorer at /")
	}
	if !strings.Contains(w.Header().Get("Content-Security-Policy"), "connect-src 'self';") {
		t.Fatal("missing CT connection policy")
	}
}

func TestImportLimits(t *testing.T) {
	handler := NewHandler(0, "local")
	for _, tc := range []struct {
		method, query, content string
		size, want             int
	}{
		{"GET", "", "", 0, 405},
		{"POST", "", "text/plain", 0, 415},
		{"POST", "format=tile&count=33&index=0", "application/octet-stream", 0, 400},
		{"POST", "format=json&count=2&index=9007199254740991", "application/octet-stream", 0, 400},
		{"POST", "format=json&count=1&index=0", "application/octet-stream", 1, 400},
		{"POST", "format=json&count=1&index=0", "application/octet-stream", 8<<20 + 1, 413},
	} {
		req := httptest.NewRequest(tc.method, "http://localhost:8080/ct-api/decode?"+tc.query, bytes.NewReader(make([]byte, tc.size)))
		req.Header.Set("Content-Type", tc.content)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != tc.want {
			t.Errorf("%s %s: got %d, want %d", tc.method, tc.query, w.Code, tc.want)
		}
	}
}

func TestEmbeddedUI(t *testing.T) {
	t.Chdir(t.TempDir())
	handler := NewHandler(0, "local")
	for _, path := range []string{"/", "/ct.js", "/ct-data.js", "/ct.css", "/ct-mark.svg", "/ct.html", "/ct-redirect.js"} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 200 || w.Body.Len() == 0 {
			t.Errorf("missing embedded asset %s", path)
		}
	}
}

func TestHostedAPI(t *testing.T) {
	t.Setenv("CT_HOSTED", "true")
	handler := NewHandler(0, "local")
	for _, tc := range []struct {
		host, origin, method, path string
		want                       int
	}{
		{"container", "", "GET", "index", 200},
		{"container:8080", "https://ct-explorer.app", "GET", "index", 200},
		{"localhost", "https://ct-explorer.app", "GET", "index", 403},
		{"container", "https://other.test", "GET", "index", 403},
		{"container", "", "POST", "locate", 403},
		{"container", "", "POST", "decode", 403},
		{"container", "https://ct-explorer.app", "POST", "locate", 400},
		{"container", "https://ct-explorer.app", "POST", "decode", 415},
	} {
		r := httptest.NewRequest(tc.method, "http://"+tc.host+"/ct-api/"+tc.path, strings.NewReader("{}"))
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != tc.want {
			t.Errorf("%+v: got %d", tc, w.Code)
		}
	}
}
