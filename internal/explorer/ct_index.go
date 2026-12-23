package explorer

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

type observedHead struct {
	Size uint64 `json:"size"`
	At   int64  `json:"at"`
}

// Completed pages are immutable. Each browser can catch up independently.
type startupSnapshot struct {
	missed                                    []string
	byteLimit                                 int
	heads                                     map[string]observedHead
	mu                                        sync.RWMutex
	pages                                     []json.RawMessage
	total, done, failed, records, storedBytes int
	running                                   bool
}

var startupIndex startupSnapshot

func (s *startupSnapshot) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != "GET" {
		http.Error(w, "GET only", 405)
		return
	}
	var after int
	var err error
	if raw := r.URL.Query().Get("after"); raw != "" {
		after, err = strconv.Atoi(raw)
	}
	s.mu.RLock()
	if err != nil || after < 0 || after > len(s.pages) {
		s.mu.RUnlock()
		http.Error(w, "Invalid page", 400)
		return
	}
	next := min(after+4, len(s.pages))
	result := map[string]any{
		"total": s.total, "done": s.done, "failed": s.failed,
		"running": s.running, "records": s.records,
		"pages": s.pages[after:next], "next": next, "more": next < len(s.pages),
	}
	if next == len(s.pages) {
		heads := make(map[string]observedHead, len(s.heads))
		for id, head := range s.heads {
			heads[id] = head
		}
		result["heads"] = heads
		result["missed"] = append([]string(nil), s.missed...)
	}
	s.mu.RUnlock()
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(result)
}

// Startup traffic has its own limiter. Interactive reads never queue behind it.
type indexLimiter struct {
	slots chan struct{}
	turn  chan struct{}
	next  time.Time
}

func newIndexLimiter() *indexLimiter {
	return &indexLimiter{slots: make(chan struct{}, 3), turn: make(chan struct{}, 1)}
}

func waitUntil(ctx context.Context, when time.Time) error {
	if delay := time.Until(when); delay > 0 {
		timer := time.NewTimer(delay)
		defer timer.Stop()
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-timer.C:
		}
	}
	return ctx.Err()
}

func (p *indexLimiter) acquire(ctx context.Context) error {
	select {
	case p.slots <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	select {
	case p.turn <- struct{}{}:
		defer func() { <-p.turn }()
	case <-ctx.Done():
		<-p.slots
		return ctx.Err()
	}
	if err := waitUntil(ctx, p.next); err != nil {
		<-p.slots
		return err
	}
	p.next = time.Now().Add(500 * time.Millisecond)
	return nil
}

// One goroutine owns all requests for an operator, including its other hostnames.
type operatorReader struct {
	limiter *indexLimiter
	next    time.Time
}

func cooldown(header string, attempt int) time.Duration {
	delay := 5 * time.Second << attempt
	if seconds, err := strconv.ParseUint(strings.TrimSpace(header), 10, 32); err == nil {
		delay = max(delay, time.Duration(seconds)*time.Second)
	} else if until, err := http.ParseTime(header); err == nil {
		delay = max(delay, time.Until(until))
	}
	return delay
}

func (r *operatorReader) fetch(ctx context.Context, url string) ([]byte, error) {
	for attempt := 0; ; attempt++ {
		if time.Until(r.next) > 2*time.Minute {
			return nil, fmt.Errorf("operator cooling down until %s", r.next.Format(time.RFC3339))
		}
		if err := waitUntil(ctx, r.next); err != nil {
			return nil, err
		}
		if err := r.limiter.acquire(ctx); err != nil {
			return nil, err
		}
		r.next = time.Now().Add(2 * time.Second)
		data, retry, err := indexFetch(ctx, url, attempt)
		<-r.limiter.slots
		if retry == 0 {
			return data, err
		}
		r.next = time.Now().Add(retry)
		if attempt == 2 || retry > 2*time.Minute {
			return nil, fmt.Errorf("%w (cooldown %s)", err, retry.Round(time.Second))
		}
		if ctx.Value(loggerKey{}) != nil {
			report(ctx, "index.retry", "status", 429, "attempt", attempt+1, "delayMs", retry.Milliseconds(), "kind", callKind("GET", url))
		} else {
			log.Printf("CT index HTTP 429 from %s, retry %d/2 in %s", url, attempt+1, retry.Round(time.Second))
		}
	}
}

func indexFetch(ctx context.Context, url string, attempt int) ([]byte, time.Duration, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, 0, err
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusTooManyRequests {
		return nil, cooldown(res.Header.Get("Retry-After"), attempt), fmt.Errorf("HTTP 429")
	}
	if res.StatusCode != 200 {
		return nil, 0, fmt.Errorf("HTTP %d", res.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	if err != nil || len(data) >= 8<<20 {
		return nil, 0, fmt.Errorf("invalid response size or read error")
	}
	return data, 0, nil
}

func usableLogs(d ctDirectory) []ctLog {
	var out []ctLog
	known := map[string]ctLog{}
	for _, op := range packagedDirectory().Operators {
		for _, l := range append(op.Logs, op.Tiled...) {
			l.Operator = op.Name
			known[l.Name] = l
		}
	}
	for _, op := range d.Operators {
		for _, l := range append(op.Logs, op.Tiled...) {
			bundled := known[l.Name]
			if _, ok := l.State["usable"]; ok && l.ID != "" && bundled.ID == l.ID {
				bundled.State = l.State
				out = append(out, bundled)
				delete(known, l.Name)
			}
		}
	}
	return out
}

func (s *startupSnapshot) run(ctx context.Context, depth int) {
	limiter := newIndexLimiter()
	directoryReader := operatorReader{limiter: limiter}
	d := packagedDirectory()
	var fresh ctDirectory
	if raw, err := directoryReader.fetch(ctx, listURL); err == nil && json.Unmarshal(raw, &fresh) == nil && fresh.All && len(fresh.Operators) > 0 {
		d = fresh
	} else {
		log.Print("CT indexing with bundled log states")
	}
	targets := usableLogs(d)
	s.mu.Lock()
	s.total = len(targets)
	s.mu.Unlock()
	log.Printf("CT indexing up to %d recent entries from each of %d usable logs", depth, len(targets))
	groups := map[string][]ctLog{}
	for _, l := range targets {
		groups[l.Operator] = append(groups[l.Operator], l)
	}
	var wg sync.WaitGroup
	for _, group := range groups {
		wg.Go(func() {
			reader := operatorReader{limiter: limiter}
			for _, l := range group {
				if ctx.Err() != nil {
					return
				}
				err := s.collect(withLogName(ctx, l.Name), l, depth, &reader)
				if err != nil {
					if ctx.Value(loggerKey{}) != nil {
						report(ctx, "index.failed", "log", l.Name)
					} else {
						log.Printf("CT index %s: %v", l.Name, err)
					}
				}
				s.mu.Lock()
				s.done++
				if err != nil {
					s.failed++
					if _, observed := s.heads[l.ID]; !observed {
						s.missed = append(s.missed, l.ID)
					}
				}
				s.mu.Unlock()
			}
		})
	}
	wg.Wait()
	s.mu.Lock()
	s.running = false
	log.Printf("CT index ready: %d entries, %d/%d logs completed, %d failed", s.records, s.done, s.total, s.failed)
	s.mu.Unlock()
}

func (s *startupSnapshot) collect(ctx context.Context, l ctLog, depth int, reader *operatorReader) error {
	head := sources["/ct-api/head/"+l.Name]
	raw, err := reader.fetch(ctx, head)
	if err != nil {
		return err
	}
	tiled := strings.HasSuffix(head, "checkpoint")
	size, err := indexTreeSize(raw, tiled)
	if err != nil {
		return err
	}
	// Bound calls when an RFC log sends very short responses.
	remaining := max(8, (depth+31)/32)
	end := size
	s.mu.Lock()
	if s.heads == nil {
		s.heads = make(map[string]observedHead)
	}
	s.heads[l.ID] = observedHead{end, time.Now().UnixMilli()}
	s.mu.Unlock()
	// Retain the exact checkpoint above. Only the reader requires complete tiles.
	if tiled {
		end -= end % 256
	}
	for end > 0 && depth > 0 {
		width := min(end, uint64(depth), 256)
		start := end - width
		for n := start; n < end; {
			if remaining == 0 {
				return fmt.Errorf("request budget exhausted after short pages")
			}
			remaining--
			url, _, ok := entryURL(head, strconv.FormatUint(n, 10))
			if !ok {
				return malformed
			}
			if !tiled {
				base, _, _ := strings.Cut(url, "&end=")
				url = base + "&end=" + strconv.FormatUint(end-1, 10)
			}
			data, err := reader.fetch(ctx, url)
			if err != nil {
				return err
			}
			rows, err := decodeRange(data, n, tiled, int(end-n))
			if err != nil || len(rows) == 0 {
				return malformed
			}
			indexedIssuers.remember(rows)
			for i := range rows {
				rows[i].DER = nil
				rows[i].Leaf = nil
			}
			page, err := json.Marshal(map[string]any{"id": l.ID, "rows": rows})
			if err != nil {
				return err
			}
			s.mu.Lock()
			limit := s.byteLimit
			if limit == 0 {
				limit = 256 << 20
			}
			if s.storedBytes+len(page) > limit {
				s.mu.Unlock()
				return fmt.Errorf("startup metadata limit reached")
			}
			s.storedBytes += len(page)
			s.pages = append(s.pages, page)
			s.records += len(rows)
			s.mu.Unlock()
			n += uint64(len(rows))
		}
		depth -= int(width)
		end = start
	}
	return nil
}

func indexTreeSize(raw []byte, tiled bool) (uint64, error) {
	var err error
	var h struct {
		Size *uint64 `json:"tree_size"`
	}
	if tiled {
		lines := strings.SplitN(string(raw), "\n", 3)
		if len(lines) < 3 {
			return 0, malformed
		}
		h.Size = new(uint64)
		*h.Size, err = strconv.ParseUint(lines[1], 10, 53)
	} else {
		err = json.Unmarshal(raw, &h)
	}
	if err != nil || h.Size == nil || *h.Size > 1<<53-1 {
		return 0, malformed
	}
	return *h.Size, nil
}
