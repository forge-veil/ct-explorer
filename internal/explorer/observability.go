package explorer

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"
)

// Keep the browser's detailed evidence separate from hosted telemetry. Only
// log labels, counters and timing; never serialize a request, error or trace.
var hostedLog = slog.New(slog.NewJSONHandler(os.Stdout, nil))
var eventID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)

type loggerKey struct{}

// Attach only names from the bundled log directory, never a supplied log ID.
func withLogName(ctx context.Context, name string) context.Context {
	if logger, ok := ctx.Value(loggerKey{}).(*slog.Logger); ok && name != "" {
		return context.WithValue(ctx, loggerKey{}, logger.With("log", name))
	}
	return ctx
}

func report(ctx context.Context, event string, fields ...any) {
	if logger, ok := ctx.Value(loggerKey{}).(*slog.Logger); ok {
		logger.Log(ctx, slog.LevelInfo, event, append([]any{"event", event}, fields...)...)
	}
}
func elapsedMS(start time.Time) float64 { return float64(time.Since(start)) / 1e6 }

type observedResponse struct {
	http.ResponseWriter
	status int
}

func (w *observedResponse) Unwrap() http.ResponseWriter { return w.ResponseWriter }
func (w *observedResponse) WriteHeader(status int) {
	w.status = status
	w.ResponseWriter.WriteHeader(status)
}

func observeAPI(next http.Handler, logger *slog.Logger) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path, api := strings.CutPrefix(r.URL.Path, "/ct-api/")
		if !api {
			next.ServeHTTP(w, r)
			return
		}
		start := time.Now()
		op, _, _ := strings.Cut(path, "/")
		switch op {
		case "head", "entry", "locate", "website", "decode", "index", "evidence", "apple-list":
		default:
			op = "other"
		}
		log := logger.With("operation", op)
		if id := r.Header.Get("X-CT-Request-ID"); eventID.MatchString(id) {
			log = log.With("requestId", id)
		}
		if id := r.Header.Get("X-CT-Lookup-ID"); eventID.MatchString(id) {
			log = log.With("lookupId", id)
		}
		ctx := context.WithValue(r.Context(), loggerKey{}, log)
		recorder := &observedResponse{w, 200}
		next.ServeHTTP(recorder, r.WithContext(ctx))
		event := "container.response"
		if recorder.status >= 400 {
			event = "container.rejected"
		}
		report(ctx, event, "status", recorder.status, "durationMs", elapsedMS(start), "cancelled", ctx.Err() != nil)
	})
}

func callKind(method, target string) string {
	switch {
	case method == "TLS":
		return "tls"
	case method == "DNS":
		return "dns"
	case strings.HasPrefix(target, familyURL+"?"):
		if strings.HasSuffix(target, "type=AAAA") {
			return "dns_aaaa"
		}
		return "dns_a"
	case strings.HasSuffix(target, "/get-sth"):
		return "tree_head"
	case strings.Contains(target, "/get-proof-by-hash?"):
		return "inclusion_proof"
	case strings.Contains(target, "/get-entries?"):
		return "entries"
	case strings.HasSuffix(target, "/checkpoint"):
		return "checkpoint"
	case strings.Contains(target, "/tile/data/"):
		return "data_tile"
	case strings.Contains(target, "/tile/"):
		return "hash_tile"
	default:
		return "other"
	}
}

func proofReason(message string) string {
	switch {
	case strings.HasPrefix(message, "Add the issuing"):
		return "issuer_required"
	case strings.HasPrefix(message, "Log missing"):
		return "unknown_log"
	case strings.HasPrefix(message, "Missing static"):
		return "missing_index"
	case strings.HasPrefix(message, "Log returned HTTP"), strings.HasPrefix(message, "Log unreachable"):
		return "upstream"
	case strings.Contains(message, "SCT"):
		return "sct"
	case strings.Contains(message, "signed tree head"):
		return "tree_head"
	case strings.Contains(message, "checkpoint"):
		return "checkpoint"
	case strings.Contains(message, "inclusion proof"):
		return "inclusion"
	default:
		return "unverified"
	}
}
