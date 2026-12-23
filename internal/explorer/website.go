package explorer

import (
	"ct-explorer/internal/egress"

	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"regexp"
	"strings"
	"sync"
	"time"
)

var dnsLabel = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`)
var dnsSuffix = regexp.MustCompile(`^[a-z]{2,63}$|^xn--[a-z0-9-]+$`)

func validWebsite(host string) bool {
	labels := strings.Split(host, ".")
	if len(host) > 253 || len(labels) < 2 || !dnsSuffix.MatchString(labels[len(labels)-1]) {
		return false
	}
	for _, label := range labels {
		if !dnsLabel.MatchString(label) {
			return false
		}
	}
	switch labels[len(labels)-1] {
	case "localhost", "local", "internal", "lan", "home", "arpa", "invalid", "test", "onion", "example":
		return false
	}
	return host != "ct-explorer.app" && !strings.HasSuffix(host, ".ct-explorer.app")
}

type siteChain struct {
	Certificates []certificateInfo
	TrustAnchor  *certificateInfo `json:",omitempty"`
	Host         string
	Retrieved    time.Time
	Certificate  []byte
	Subjects     []string
	expires      time.Time
}

type siteReader struct {
	filter    *http.Client
	mu        sync.Mutex
	cache     map[string]siteChain
	slots     chan struct{}
	resolve   func(context.Context, string, string) ([]netip.Addr, error)
	handshake func(context.Context, string, netip.Addr) (tls.ConnectionState, error)
}

func newSiteReader() *siteReader {
	return &siteReader{
		cache: make(map[string]siteChain), slots: make(chan struct{}, 4),
		resolve: net.DefaultResolver.LookupNetIP, handshake: readSiteTLS,
	}
}

// Only numeric destinations reach the dialer. Preserve the DNS name for SNI
// and normal certificate verification. Never send application data.
func readSiteTLS(ctx context.Context, host string, ip netip.Addr) (tls.ConnectionState, error) {
	d := tls.Dialer{Config: &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}}
	conn, err := d.DialContext(ctx, "tcp", net.JoinHostPort(ip.String(), "443"))
	if err != nil {
		return tls.ConnectionState{}, err
	}
	defer conn.Close()
	return conn.(*tls.Conn).ConnectionState(), nil
}

func (s *siteReader) addresses(ctx context.Context, host string) ([]netip.Addr, error) {
	if s.filter != nil {
		return familyAddresses(ctx, s.filter, host)
	}
	// Absolute name avoids resolver search suffixes. Reject mixed public/private answers.
	dns := beginCall(ctx, "DNS", host+".")
	ips, err := s.resolve(ctx, "ip", host+".")
	if err != nil || len(ips) == 0 {
		dns("Failed")
		return nil, egress.ErrDestination
	}
	for _, ip := range ips {
		if !egress.PublicAddress(ip) {
			dns("Blocked")
			return nil, egress.ErrDestination
		}
	}
	dns("Resolved")
	return ips, nil
}

func (s *siteReader) read(ctx context.Context, host string, ips []netip.Addr) (siteChain, error) {
	var result siteChain
	for _, ip := range ips[:min(3, len(ips))] {
		finish := beginCall(ctx, "TLS", host+":443")
		state, err := s.handshake(ctx, host, ip.Unmap())
		if err != nil || len(state.VerifiedChains) == 0 || len(state.PeerCertificates) == 0 {
			finish("Failed")
			continue
		}
		finish("Verified")
		// Keep the local trust anchor separate from the downloadable PEM.
		chain := state.VerifiedChains[0]
		if len(chain) == 0 || len(chain) > 12 {
			return result, egress.ErrDestination
		}
		now := time.Now().UTC()
		result = siteChain{Host: host, Retrieved: now, expires: now.Add(5 * time.Minute)}
		if len(chain) > 1 {
			anchor := chain[len(chain)-1]
			root := describeCertificate(anchor)
			root.Root = isRootCA(anchor)
			result.TrustAnchor = &root
			if root.Until.Before(result.expires) {
				result.expires = root.Until
			}
		}
		var data bytes.Buffer
		for _, cert := range chain[:max(1, len(chain)-1)] {
			if cert.NotAfter.Before(result.expires) {
				result.expires = cert.NotAfter
			}
			if err := pem.Encode(&data, &pem.Block{Type: "CERTIFICATE", Bytes: cert.Raw}); err != nil || data.Len() > 700000 {
				return siteChain{}, egress.ErrDestination
			}
			result.Subjects = append(result.Subjects, cert.Subject.String())
			result.Certificates = append(result.Certificates, describeCertificate(cert))
		}
		result.Certificate = data.Bytes()
		return result, nil
	}
	return result, errors.New("TLS unavailable")
}

func (s *siteReader) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Method != http.MethodPost || r.Header.Get("Content-Type") != "application/json" {
		http.Error(w, "Expected a website lookup.", 400)
		return
	}
	var input struct{ Host string }
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF {
		http.Error(w, "Enter a public hostname.", 400)
		return
	}
	host := strings.ToLower(strings.TrimSpace(input.Host))
	if !validWebsite(host) {
		http.Error(w, "Enter a public DNS name without a URL, port or path.", 400)
		return
	}
	s.mu.Lock()
	result, ok := s.cache[host]
	s.mu.Unlock()
	ctx, trace := withLookupTrace(r.Context())
	trace.enableStream(w, r)
	cached := ok && time.Now().Before(result.expires)
	if !cached || s.filter != nil {
		select {
		case s.slots <- struct{}{}:
			defer func() { <-s.slots }()
		default:
			http.Error(w, "Website lookup is busy. Try again shortly.", 429)
			return
		}
		ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		ips, err := s.addresses(ctx, host)
		if err == nil && !cached {
			result, err = s.read(ctx, host, ips)
		}
		if err != nil {
			status, message := http.StatusBadGateway, "Could not retrieve a verified public TLS chain. Try uploading a certificate instead."
			if errors.Is(err, errSitePolicy) {
				status, message = http.StatusForbidden, "Website lookup blocked by the destination policy."
			} else if errors.Is(err, errSiteDNS) {
				status, message = http.StatusServiceUnavailable, "Website filtering is unavailable. Try again later."
			}
			event, reason := "website.failed", "tls"
			if errors.Is(err, errSitePolicy) {
				event, reason = "website.blocked", "destination_policy"
			} else if errors.Is(err, errSiteDNS) {
				reason = "filter_unavailable"
			} else if len(ips) == 0 {
				reason = "dns"
			}
			report(ctx, event, "reason", reason, "status", status, "durationMs", elapsedMS(trace.start))
			trace.respond(w, status, map[string]any{"Error": message, "Calls": trace.snapshot()})
			return
		}
	}
	if !cached {
		s.mu.Lock()
		if len(s.cache) >= 128 {
			for key, entry := range s.cache {
				if !time.Now().Before(entry.expires) {
					delete(s.cache, key)
				}
			}
		}
		if len(s.cache) < 128 {
			s.cache[host] = result
		}
		s.mu.Unlock()
	}
	report(ctx, "website.completed", "cached", cached, "chainLength", len(result.Subjects), "durationMs", elapsedMS(trace.start))
	trace.respond(w, http.StatusOK, struct {
		siteChain
		Cached bool
		Calls  []lookupCall
	}{result, cached, trace.snapshot()})
}
