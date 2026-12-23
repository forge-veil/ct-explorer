package explorer

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"sync"
	"time"
)

// A scheduled job is separate from local startup indexing. The container
// bridge strips the control header from every public request.
type hostedCollector struct {
	mu    sync.Mutex
	id    int64
	batch *startupSnapshot
}

func (c *hostedCollector) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.Header.Get("X-CT-Job"), 10, 64)
	if r.Method != "POST" || r.Host != "container" || err != nil || id <= 0 {
		http.NotFound(w, r)
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if id > c.id {
		if c.batch != nil {
			c.batch.mu.RLock()
			running := c.batch.running
			c.batch.mu.RUnlock()
			if running {
				http.Error(w, "Collection in progress", 409)
				return
			}
		}
		c.id = id
		c.batch = &startupSnapshot{running: true, byteLimit: 8 << 20}
		go func(batch *startupSnapshot) {
			ctx := context.WithValue(context.Background(), loggerKey{}, hostedLog.With("jobId", strconv.FormatInt(id, 10)))
			ctx, cancel := context.WithTimeout(ctx, 8*time.Minute)
			defer cancel()
			batch.run(ctx, 32)
		}(c.batch)
	}
	if id != c.id {
		http.Error(w, "Expired job", 409)
		return
	}
	batch := c.batch
	batch.mu.RLock()
	defer batch.mu.RUnlock()
	if batch.running {
		w.WriteHeader(http.StatusAccepted)
		return
	}
	if batch.records == 0 || batch.done != batch.total {
		http.Error(w, "Incomplete CT snapshot", 503)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"total": batch.total, "done": batch.done, "failed": batch.failed,
		"records": batch.records, "pages": batch.pages, "heads": batch.heads, "missed": batch.missed,
	})
}
