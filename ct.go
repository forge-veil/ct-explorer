package main

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Only the packaged directory can define outbound CT log destinations.
// Browser input selects a log by name and never supplies a URL.
//
//go:embed web/ct-data.js
var directory []byte

const appleListURL = "https://valid.apple.com/ct/log_list/current_log_list.json"
const listURL = "https://www.gstatic.com/ct/log_list/v3/all_logs_list.json"

type ctLog struct {
	Name, URL  string
	Key        string
	Submission string                     `json:"submission_url"`
	Operator   string                     `json:"-"`
	ID         string                     `json:"log_id"`
	State      map[string]json.RawMessage `json:"state"`
	Monitor    string                     `json:"monitoring_url"`
}

type ctDirectory struct {
	All       bool `json:"is_all_logs"`
	Operators []struct {
		Name  string
		Logs  []ctLog
		Tiled []ctLog `json:"tiled_logs"`
	}
}

func packagedDirectory() ctDirectory {
	var d ctDirectory
	data := bytes.TrimSuffix(bytes.TrimSpace(bytes.TrimPrefix(directory, []byte("const ctSnapshot = "))), []byte(";"))
	if err := json.Unmarshal(data, &d); err != nil {
		panic(err)
	}
	return d
}

func ctSources() map[string]string {
	d := packagedDirectory()
	sources := map[string]string{"/ct-api/list": listURL, "/ct-api/apple-list": appleListURL}
	for _, o := range d.Operators {
		for _, l := range o.Logs {
			sources["/ct-api/head/"+l.Name] = l.URL + "ct/v1/get-sth"
		}
		for _, l := range o.Tiled {
			sources["/ct-api/head/"+l.Name] = l.Monitor + "checkpoint"
		}
	}
	return sources
}

var sources = ctSources()
var client = newCTClient()

func serveCT(w http.ResponseWriter, r *http.Request) {
	url, ok := sources[r.URL.Path]
	name, isEntry := strings.CutPrefix(r.URL.Path, "/ct-api/entry/")
	var index uint64
	count := 1
	if isEntry {
		head := sources["/ct-api/head/"+name]
		url, index, ok = entryURL(head, r.URL.Query().Get("index"))
		if raw := r.URL.Query().Get("count"); raw != "" {
			count, _ = strconv.Atoi(raw)
			if count < 1 || count > 32 || index+uint64(count) > 1<<53 {
				http.Error(w, "Invalid entry range", 400)
				return
			}
			if ok && strings.HasSuffix(head, "get-sth") {
				url, _, _ = strings.Cut(url, "&end=")
				url += "&end=" + strconv.FormatUint(index+uint64(count)-1, 10)
			}
		}
	}
	if !ok || r.Method != "GET" {
		http.NotFound(w, r)
		return
	}
	req, err := http.NewRequestWithContext(r.Context(), "GET", url, nil)
	if err != nil {
		http.Error(w, "Invalid source", 502)
		return
	}
	start := time.Now()
	res, err := client.Do(req)
	if err != nil {
		report(r.Context(), "ct.upstream", "status", 0, "kind", callKind("GET", url), "durationMs", elapsedMS(start))
		http.Error(w, "Source unreachable", 502)
		return
	}
	defer res.Body.Close()
	limit := int64(2 << 20)
	if isEntry {
		limit = 8 << 20
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, limit))
	report(r.Context(), "ct.upstream", "status", res.StatusCode, "kind", callKind("GET", url), "durationMs", elapsedMS(start))
	if res.StatusCode != 200 {
		http.Error(w, "Log returned HTTP "+strconv.Itoa(res.StatusCode), 502)
		return
	}
	if err != nil || int64(len(data)) >= limit {
		http.Error(w, "Source unavailable", 502)
		return
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	if isEntry {
		e, err := readPage(data, index, strings.HasSuffix(sources["/ct-api/head/"+name], "checkpoint"), count)
		if err != nil {
			http.Error(w, "Invalid entry response", 502)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Query().Has("count") {
			json.NewEncoder(w).Encode(e)
		} else {
			json.NewEncoder(w).Encode(e[0])
		}
		return
	}
	w.Write(data)
}

// serveDecode parses a saved CT response without contacting any log.
func serveDecode(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST")
		http.Error(w, "POST required", http.StatusMethodNotAllowed)
		return
	}
	if r.Header.Get("Content-Type") != "application/octet-stream" {
		http.Error(w, "Expected binary data", http.StatusUnsupportedMediaType)
		return
	}
	q := r.URL.Query()
	first, err := strconv.ParseUint(q.Get("index"), 10, 53)
	count, countErr := strconv.Atoi(q.Get("count"))
	format := q.Get("format")
	if err != nil || countErr != nil || count < 1 || count > 32 || first+uint64(count) > 1<<53 || (format != "tile" && format != "json") {
		http.Error(w, "Invalid entry range or format", http.StatusBadRequest)
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 8<<20))
	if err != nil {
		http.Error(w, "Cannot read file. Choose a file up to 8 MiB.", http.StatusRequestEntityTooLarge)
		return
	}
	page, err := readPage(data, first, format == "tile", count)
	if err != nil {
		http.Error(w, "Cannot decode this response. Check the log format and index.", http.StatusBadRequest)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(page)
}
