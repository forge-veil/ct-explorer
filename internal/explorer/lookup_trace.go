package explorer

import (
	"context"
	"encoding/json"
	"net/http"
	"sort"
	"sync"
	"time"
)

// Keep timings local to this lookup. Do not retain headers, bodies or DNS answers.
type lookupCall struct {
	Method, Target, Status string
	StartMS, DurationMS    float64
}

type lookupTrace struct {
	start  time.Time
	mu     sync.Mutex
	calls  []lookupCall
	stream http.ResponseWriter
	nextID int
}
type traceKey struct{}

func withLookupTrace(ctx context.Context) (context.Context, *lookupTrace) {
	t := &lookupTrace{start: time.Now()}
	return context.WithValue(ctx, traceKey{}, t), t
}

func beginCall(ctx context.Context, method, target string) func(string) {
	t, _ := ctx.Value(traceKey{}).(*lookupTrace)
	if t == nil {
		return func(string) {}
	}
	t.mu.Lock()
	id := t.nextID
	t.nextID++
	start := time.Now()
	offset := float64(start.Sub(t.start)) / 1e6
	t.emit(id, lookupCall{method, target, "Running", offset, 0})
	t.mu.Unlock()
	return func(status string) {
		call := lookupCall{method, target, status, offset, float64(time.Since(start)) / 1e6}
		t.mu.Lock()
		t.calls = append(t.calls, call)
		t.emit(id, call)
		t.mu.Unlock()
		report(ctx, "lookup.call", "callId", id, "kind", callKind(method, target), "status", status, "durationMs", call.DurationMS)
	}
}

func (t *lookupTrace) snapshot() []lookupCall {
	t.mu.Lock()
	defer t.mu.Unlock()
	calls := append([]lookupCall{}, t.calls...)
	sort.SliceStable(calls, func(i, j int) bool { return calls[i].StartMS < calls[j].StartMS })
	return calls
}

// Streaming is opt-in. Delay committing headers until the first outbound call
// so validation and admission failures keep their normal HTTP status codes.
func (t *lookupTrace) enableStream(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Accept") == "application/x-ndjson" {
		t.stream = w
	}
}

func (t *lookupTrace) emit(id int, call lookupCall) {
	if t.stream == nil {
		return
	}
	if id == 0 && call.Status == "Running" {
		t.stream.Header().Set("Content-Type", "application/x-ndjson")
		t.stream.Header().Set("Cache-Control", "no-store, no-transform")
	}
	json.NewEncoder(t.stream).Encode(struct {
		ID   int
		Call lookupCall
	}{id, call})
	http.NewResponseController(t.stream).Flush()
}

func (t *lookupTrace) respond(w http.ResponseWriter, status int, data any) {
	if t.stream != nil && t.nextID > 0 {
		// Once streaming has begun the logical result travels in the final frame.
		json.NewEncoder(w).Encode(struct{ Result any }{data})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}
