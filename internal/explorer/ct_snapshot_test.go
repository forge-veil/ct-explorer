package explorer

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestHostedCollector(t *testing.T) {
	c := hostedCollector{id: 123, batch: &startupSnapshot{running: true}}
	check := func(host, method, id string, want int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, "http://"+host+"/internal/collect", nil)
		req.Header.Set("X-CT-Job", id)
		w := httptest.NewRecorder()
		c.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s %s: %d, want %d", host, method, id, w.Code, want)
		}
		return w
	}
	check("container", "POST", "", 404)
	check("container", "GET", "123", 404)
	check("localhost", "POST", "123", 404)
	check("container", "POST", "123", 202)
	check("container", "POST", "124", 409)
	check("container", "POST", "122", 409)
	c.batch.running = false
	check("container", "POST", "123", 503)
	c.batch.records = 1
	c.batch.total = 2
	c.batch.done = 1
	check("container", "POST", "123", 503)
	c.batch.done = 2
	c.batch.failed = 1
	c.batch.pages = []json.RawMessage{json.RawMessage(`{"id":"log","rows":[{"Index":12}]}`)}
	w := check("container", "POST", "123", http.StatusOK)
	var result struct {
		Records, Failed int
		Pages           []json.RawMessage
	}
	if json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Records != 1 || result.Failed != 1 || len(result.Pages) != 1 {
		t.Fatal(w.Body.String())
	}
}
