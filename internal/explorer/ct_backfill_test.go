package explorer

import (
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestHistorySampling(t *testing.T) {
	const hour = historyHour
	const start = 90 * 24 * hour
	for _, tiled := range []bool{true, false} {
		const size = 180 * 24 * 3600
		job := historyJob{Start: start}
		batch, err := sampleHistory(job, size, tiled, func(index uint64, width int) ([]entry, error) {
			if index+uint64(width) > size || tiled && index%256+uint64(width) > 256 {
				t.Fatalf("invalid range %d+%d", index, width)
			}
			var rows []entry
			for i := range width {
				n := index + uint64(i)
				rows = append(rows, entry{Index: n, Timestamp: time.Unix(int64(n), 0).UTC().Format(time.RFC3339Nano), DER: []byte{1}, Leaf: []byte{2}})
			}
			return rows, nil
		})
		if err != nil || len(batch.Rows) != 384 || batch.Probes > 34 {
			t.Fatalf("tiled=%v, %v probes=%d hours=%v", tiled, err, batch.Probes, batch.Hours)
		}
		seen := map[uint64]bool{}
		for _, r := range batch.Rows {
			if seen[r.Index] || r.DER != nil || r.Leaf != nil || int64(r.Index)*1000 < start || int64(r.Index)*1000 >= start+12*hour {
				t.Fatal(r)
			}
			seen[r.Index] = true
		}
	}
}

func TestHistorySparse(t *testing.T) {
	job := historyJob{Start: 24 * historyHour}
	batch, err := sampleHistory(job, 5, false, func(start uint64, width int) ([]entry, error) {
		var rows []entry
		for i, h := range []int64{-1, 2, 1, 2, 12} {
			rows = append(rows, entry{Index: uint64(i), Timestamp: time.UnixMilli(job.Start + h*historyHour).UTC().Format(time.RFC3339Nano)})
		}
		return rows, nil
	})
	if err != nil || batch.Hours[1] != 1 || batch.Hours[2] != 2 || len(batch.Rows) != 3 || batch.Probes != 1 {
		t.Fatal(batch, err)
	}
}

func TestHistoryInternalOnly(t *testing.T) {
	for _, tc := range []struct {
		host, header string
		want         int
	}{{"container", "", 404}, {"external", "backfill-v1", 404}, {"container", "backfill-v1", 400}} {
		req := httptest.NewRequest("POST", "http://"+tc.host+"/internal/backfill", strings.NewReader(`{"Name":"not-in-directory","Start":100}`))
		req.Header.Set("X-CT-Job", tc.header)
		w := httptest.NewRecorder()
		newIndexLimiter().serveBackfill(w, req)
		if w.Code != tc.want {
			t.Fatal(w.Code)
		}
	}
}

func TestHistoryQuarter(t *testing.T) {
	// A changing issuance rate, with a deliberately long, quiet startup period.
	const size = uint64(1000000000)
	const day = 24 * historyHour
	covered, probes := 0, 0
	for start := 90 * day; start < 180*day; start += 12 * historyHour {
		sample, err := sampleHistory(historyJob{Start: start}, size, true, func(index uint64, width int) ([]entry, error) {
			rows := make([]entry, width)
			for i := range rows {
				n := index + uint64(i)
				x := float64(n) / float64(size)
				ms := int64((2*x - x*x) * float64(180*day))
				rows[i] = entry{Index: n, Timestamp: time.UnixMilli(ms).UTC().Format(time.RFC3339Nano)}
			}
			return rows, nil
		})
		if err != nil {
			t.Fatal(err)
		}
		for _, n := range sample.Hours {
			if n > 0 {
				covered++
			}
		}
		probes += sample.Probes
	}
	t.Logf("synthetic coverage %d/2160 hours in %d probes", covered, probes)
	if covered < 2100 {
		t.Fatal("too many empty hours on a smooth log")
	}
}
