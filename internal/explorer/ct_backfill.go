package explorer

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Historical batches are samples of entry timestamps, never observed heads.
// Anchors are search hints only. CT timestamps need not be ordered by index.
const historyHour = int64(time.Hour / time.Millisecond)
const maxHistoryProbes = 34

type historyPoint struct {
	I uint64
	T int64
}
type historyJob struct {
	Name  string
	Start int64
}
type historyBatch struct {
	ID     string
	Start  int64
	Rows   []entry
	Probes int
	Hours  [12]int
}

// Use the closest timestamps bracketing the midpoint of a missing hour.
// Constrain the next read to unseen indices. An inversion or sparse log
// may leave an hour empty, which is reported rather than extrapolated.
func historyIndex(points []historyPoint, target int64, bisect bool) (uint64, bool) {
	var lo, hi *historyPoint
	for i := range points {
		p := &points[i]
		if p.T < target {
			if lo == nil || p.T > lo.T || p.T == lo.T && p.I > lo.I {
				lo = p
			}
		} else if hi == nil || p.T < hi.T || p.T == hi.T && p.I < hi.I {
			hi = p
		}
	}
	if lo == nil || hi == nil || hi.I <= lo.I+1 {
		return 0, false
	}
	width := hi.I - lo.I
	if bisect {
		return lo.I + width/2, true
	}
	delta := uint64(float64(width) * (float64(target) - float64(lo.T)) / (float64(hi.T) - float64(lo.T)))
	return lo.I + min(width-1, max(uint64(1), delta)), true
}

func sampleHistory(job historyJob, size uint64, tiled bool, read func(uint64, int) ([]entry, error)) (historyBatch, error) {
	batch := historyBatch{Start: job.Start, Rows: []entry{}}
	if tiled {
		size -= size % 256
	}
	if size == 0 {
		return batch, nil
	}
	seen := map[uint64]bool{}
	starts := map[uint64]bool{}
	var points []historyPoint
	probe := func(index uint64) error {
		width := min(size, uint64(32))
		start := min(index-min(index, width/2), size-width)
		if tiled {
			start = max(index/256*256, min(start, index/256*256+256-width))
		}
		if starts[start] || batch.Probes >= maxHistoryProbes {
			return nil
		}
		starts[start] = true
		batch.Probes++
		rows, err := read(start, int(width))
		if err != nil {
			return err
		}
		if len(rows) == 0 {
			return malformed
		}
		for _, row := range rows {
			if seen[row.Index] {
				continue
			}
			seen[row.Index] = true
			t, err := time.Parse(time.RFC3339Nano, row.Timestamp)
			if err != nil {
				return malformed
			}
			ms := t.UnixMilli()
			points = append(points, historyPoint{row.Index, ms})
			if ms < job.Start || ms >= job.Start+12*historyHour {
				continue
			}
			h := (ms - job.Start) / historyHour
			if batch.Hours[h] >= 32 {
				continue
			}
			batch.Hours[h]++
			row.DER = nil
			row.Leaf = nil
			batch.Rows = append(batch.Rows, row)
		}
		return nil
	}
	for _, i := range []uint64{0, size - 1} {
		if err := probe(i); err != nil {
			return batch, err
		}
	}
	// First locate the window, then visit both halves before refining gaps.
	hours := []int{6, 3, 9, 1, 4, 7, 10, 0, 2, 5, 8, 11}
	for batch.Probes < maxHistoryProbes {
		previous := batch.Probes
		for _, h := range hours {
			if batch.Hours[h] >= 32 {
				continue
			}
			target := job.Start + int64(h)*historyHour + historyHour/2
			// Near a quiet tail, repeated interpolation can make little progress.
			// Periodic bisection shrinks the bracket even when the rate changes.
			i, ok := historyIndex(points, target, batch.Probes%4 == 0 && (len(batch.Rows) == 0 || batch.Probes >= 20))
			if !ok {
				continue
			}
			if err := probe(i); err != nil {
				return batch, err
			}
		}
		if batch.Probes == previous {
			break
		}
	}
	return batch, nil
}

func (limiter *indexLimiter) serveBackfill(w http.ResponseWriter, r *http.Request) {
	if r.Host != "container" || r.Method != "POST" || r.Header.Get("X-CT-Job") != "backfill-v1" {
		http.NotFound(w, r)
		return
	}
	var job historyJob
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&job) != nil {
		http.Error(w, "Invalid job", 400)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 80*time.Second)
	defer cancel()
	reader := operatorReader{limiter: limiter}
	w.Header().Set("Content-Type", "application/json")
	if job.Name == "" && job.Start == 0 {
		raw, err := reader.fetch(ctx, listURL)
		var d ctDirectory
		if err != nil || json.Unmarshal(raw, &d) != nil || !d.All {
			http.Error(w, "Directory unavailable", 503)
			return
		}
		type target struct{ Name, Operator, ID string }
		var logs []target
		for _, l := range usableLogs(d) {
			logs = append(logs, target{l.Name, l.Operator, l.ID})
		}
		json.NewEncoder(w).Encode(logs)
		return
	}
	head := sources["/ct-api/head/"+job.Name]
	now := time.Now().UnixMilli()
	if head == "" || job.Start%(12*historyHour) != 0 || job.Start < now-400*24*historyHour || job.Start > now-12*historyHour {
		http.Error(w, "Invalid window", 400)
		return
	}
	raw, err := reader.fetch(ctx, head)
	tiled := strings.HasSuffix(head, "checkpoint")
	size, parseErr := indexTreeSize(raw, tiled)
	if err != nil || parseErr != nil {
		http.Error(w, "Head unavailable", 503)
		return
	}
	batch, err := sampleHistory(job, size, tiled, func(start uint64, n int) ([]entry, error) {
		url, _, ok := entryURL(head, strconv.FormatUint(start, 10))
		if !ok {
			return nil, malformed
		}
		if !tiled {
			base, _, _ := strings.Cut(url, "&end=")
			url = base + "&end=" + strconv.FormatUint(start+uint64(n)-1, 10)
		}
		data, err := reader.fetch(ctx, url)
		if err != nil {
			return nil, err
		}
		return decodeRange(data, start, tiled, n)
	})
	if err != nil {
		http.Error(w, "Sample unavailable", 503)
		return
	}
	for _, op := range packagedDirectory().Operators {
		for _, l := range append(op.Logs, op.Tiled...) {
			if l.Name == job.Name {
				batch.ID = l.ID
			}
		}
	}
	data, err := json.Marshal(batch)
	if err != nil || len(data) > 4<<20 {
		http.Error(w, "Sample too large", 502)
		return
	}
	w.Write(data)
}
