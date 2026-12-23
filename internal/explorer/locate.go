package explorer

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/x509"
	"encoding/asn1"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"golang.org/x/mod/sumdb/tlog"
)

var sctOID = asn1.ObjectIdentifier{1, 3, 6, 1, 4, 1, 11129, 2, 4, 2}

// Strip just the embedded SCT extension, preserving the exact DER of
// the other TBS fields (including string types and algorithm parameters).
func precertTBS(cert *x509.Certificate) ([]byte, error) {
	var fields []asn1.RawValue
	if rest, err := asn1.Unmarshal(cert.RawTBSCertificate, &fields); err != nil || len(rest) != 0 || len(fields) == 0 {
		return nil, malformed
	}
	ext := &fields[len(fields)-1]
	var items []asn1.RawValue
	if ext.Class != 2 || ext.Tag != 3 {
		return nil, malformed
	}
	if rest, err := asn1.Unmarshal(ext.Bytes, &items); err != nil || len(rest) != 0 || len(items) != len(cert.Extensions) {
		return nil, malformed
	}
	for i, x := range cert.Extensions {
		if x.Id.Equal(sctOID) {
			items = append(items[:i], items[i+1:]...)
			ext.FullBytes = nil
			var err error
			ext.Bytes, err = asn1.Marshal(items)
			if err != nil {
				return nil, err
			}
			return asn1.Marshal(fields)
		}
	}
	return nil, malformed
}

type receipt struct {
	id                               string
	timestamp, extensions, signature []byte
}

func receipts(cert *x509.Certificate) ([]receipt, error) {
	for _, ext := range cert.Extensions {
		if !ext.Id.Equal(sctOID) {
			continue
		}
		var raw []byte
		if rest, err := asn1.Unmarshal(ext.Value, &raw); err != nil || len(rest) != 0 {
			return nil, malformed
		}
		c := cursor{b: raw}
		list := cursor{b: c.vector(2)}
		if c.bad || len(c.b) > 0 {
			return nil, malformed
		}
		var out []receipt
		for len(list.b) > 0 {
			r := cursor{b: list.vector(2)}
			if list.bad || !bytes.Equal(r.take(1), []byte{0}) {
				return nil, malformed
			}
			s := receipt{id: base64.StdEncoding.EncodeToString(r.take(32)), timestamp: r.take(8), extensions: r.vector(2), signature: r.b}
			if r.bad || len(s.signature) < 5 {
				return nil, malformed
			}
			out = append(out, s)
			if len(out) > 16 {
				return nil, errors.New("Too many SCTs in one certificate.")
			}
		}
		if len(out) > 0 {
			return out, nil
		}
	}
	return nil, nil
}
func (s receipt) index() int64 {
	c := cursor{b: s.extensions}
	for len(c.b) > 0 {
		typ := c.take(1)[0]
		data := c.vector(2)
		if c.bad {
			return -1
		}
		if typ == 0 && len(data) == 5 {
			return int64(data[0])<<32 | int64(binary.BigEndian.Uint32(data[1:]))
		}
	}
	return -1
}
func (s receipt) leaf(tbs, issuerHash []byte) []byte {
	b := append([]byte{0, 0}, s.timestamp...)
	b = append(b, 0, 1)
	b = append(b, issuerHash...)
	b = append(b, byte(len(tbs)>>16), byte(len(tbs)>>8), byte(len(tbs)))
	b = append(b, tbs...)
	b = binary.BigEndian.AppendUint16(b, uint16(len(s.extensions)))
	return append(b, s.extensions...)
}

// Startup entries are hints only. A matching issuer name is never evidence:
// the candidate must reproduce the signature on the submitted SCT.
type issuerHints struct {
	sync.RWMutex
	byName map[[32]byte][][32]byte
}

var indexedIssuers issuerHints

func (h *issuerHints) remember(rows []entry) {
	h.Lock()
	defer h.Unlock()
	if h.byName == nil {
		h.byName = make(map[[32]byte][][32]byte)
	}
	for _, row := range rows {
		if row.Issuer == "" || row.Kind != "Precertificate" || len(row.Leaf) < 44 {
			continue
		}
		name := sha256.Sum256([]byte(row.Issuer))
		hashes := h.byName[name]
		if len(hashes) >= 8 || len(hashes) == 0 && len(h.byName) >= 4096 {
			continue
		}
		key := [32]byte(row.Leaf[12:44])
		if !slices.Contains(hashes, key) {
			h.byName[name] = append(hashes, key)
		}
	}
}

func (h *issuerHints) candidates(issuer string) [][32]byte {
	h.RLock()
	defer h.RUnlock()
	return slices.Clone(h.byName[sha256.Sum256([]byte(issuer))])
}

type sighting struct {
	SCTTime   uint64 `json:",omitempty"`
	SCTStatus string `json:",omitempty"`
	LogID     string
	Error     string    `json:",omitempty"`
	Proof     *evidence `json:",omitempty"`
	Entry     *entry    `json:",omitempty"`
}

func (l ctLog) locate(ctx context.Context, s receipt, tbs, issuer []byte, h *tlog.Hash, idx int64) (result sighting) {
	ctx = withLogName(ctx, l.Name)
	start := time.Now()
	defer func() {
		if result.Proof == nil {
			report(ctx, "proof.failed", "reason", proofReason(result.Error), "durationMs", elapsedMS(start))
		} else {
			report(ctx, "proof.verified", "sctVerified", result.Proof.SCTVerified, "durationMs", elapsedMS(start))
		}
	}()
	result.LogID = s.id
	if tbs != nil {
		result.SCTTime = binary.BigEndian.Uint64(s.timestamp)
		result.SCTStatus = "unknown"
	}
	if l.ID == "" {
		result.Error = "Log missing from the bundled directory."
		return
	}
	if tbs != nil {
		if l.Monitor != "" {
			idx = s.index()
			if idx < 0 {
				result.Error = "Missing static SCT leaf index."
				return
			}
		}
		if issuer != nil {
			leaf := s.leaf(tbs, issuer)
			if !l.verify(leaf, s.signature) {
				result.SCTStatus = "invalid"
				result.Error = "SCT signature does not match the certificate and issuer."
				return
			}
			result.SCTStatus = "verified"
			hash := tlog.RecordHash(leaf)
			h = &hash
		} else if l.Monitor == "" {
			result.Error = "Add the issuing certificate to resolve this RFC 6962 SCT."
			return
		}
	}
	p, e, err := l.resolve(ctx, h, idx)
	if err != nil {
		result.Error = err.Error()
		return
	}
	if tbs != nil {
		// Without an issuer, bind the submitted TBS and SCT to the exact
		// issuer hash in the authenticated static leaf.
		if len(e.Leaf) < 44 || !bytes.Equal(e.Leaf, s.leaf(tbs, e.Leaf[12:44])) || !l.verify(e.Leaf, s.signature) {
			result.Error = "The logged precertificate does not match this SCT."
			return
		}
	}
	if tbs != nil {
		result.SCTStatus = "verified"
	}
	p.SCTVerified = tbs != nil
	result.Proof, result.Entry = &p, &e
	return
}

func certificates(raw []byte) ([]*x509.Certificate, error) {
	if !bytes.HasPrefix(bytes.TrimSpace(raw), []byte("-----BEGIN")) {
		return x509.ParseCertificates(raw)
	}
	var chain []*x509.Certificate
	for len(bytes.TrimSpace(raw)) > 0 {
		block, rest := pem.Decode(raw)
		if block == nil || block.Type != "CERTIFICATE" {
			return nil, errors.New("Supply only PEM certificate blocks, without private keys.")
		}
		cert, err := x509.ParseCertificate(block.Bytes)
		if err != nil {
			return nil, err
		}
		chain = append(chain, cert)
		raw = rest
	}
	return chain, nil
}

type locateRequest struct {
	LogID, Hash         string
	Certificate, Issuer []byte
	Index               *int64
}
type lookup struct {
	CertificateDER []byte            `json:",omitempty"`
	Certificates   []certificateInfo `json:",omitempty"`
	CommonName     string            `json:",omitempty"`
	Organization   []string          `json:",omitempty"`

	Calls        []lookupCall
	IssuanceHash string `json:",omitempty"`
	Subject      string
	Issuer       string `json:",omitempty"`
	Fingerprint  string
	Results      []sighting
}

func lookupLogs() map[string]ctLog {
	logs := map[string]ctLog{}
	for _, o := range packagedDirectory().Operators {
		for _, l := range append(o.Logs, o.Tiled...) {
			logs[l.ID] = l
		}
	}
	return logs
}
func parseDigest(value string) (tlog.Hash, error) {
	value = strings.TrimSpace(value)
	if b, err := hex.DecodeString(strings.ReplaceAll(value, ":", "")); err == nil && len(b) == 32 {
		return tlog.Hash(b), nil
	}
	return tlog.ParseHash(value)
}
func findCertificate(ctx context.Context, q locateRequest, logs map[string]ctLog) (lookup, error) {
	var out lookup
	if q.Hash != "" || q.LogID != "" {
		id, err := parseDigest(q.LogID)
		l, ok := logs[id.String()]
		if err != nil || !ok {
			return out, errors.New("Choose a bundled log or enter its SHA-256 log ID.")
		}
		h, err := parseDigest(q.Hash)
		if err != nil {
			return out, errors.New("Enter a 32-byte Merkle leaf hash in hex or Base64.")
		}
		var idx int64
		if l.Monitor != "" {
			if q.Index == nil || *q.Index < 0 {
				return out, errors.New("Static logs require a leaf index as well as the hash.")
			}
			idx = *q.Index
		}
		out.Results = []sighting{l.locate(ctx, receipt{id: l.ID}, nil, nil, &h, idx)}
		if e := out.Results[0].Entry; e != nil {
			if cert, err := x509.ParseCertificate(e.DER); err == nil {
				out.Certificates = []certificateInfo{describeCertificate(cert)}
			}
		}
		return out, nil
	}
	chain, err := certificates(q.Certificate)
	if err != nil || len(chain) == 0 {
		return out, errors.New("Use a PEM or DER certificate, with the leaf first.")
	}
	if len(q.Issuer) > 0 {
		extra, err := certificates(q.Issuer)
		if err != nil {
			return out, errors.New("Invalid issuer certificate.")
		}
		chain = append(chain, extra...)
	}
	cert := chain[0]
	list, err := receipts(cert)
	if err != nil {
		return out, err
	}
	for _, c := range chain {
		out.Certificates = append(out.Certificates, describeCertificate(c))
	}
	out.CertificateDER = cert.Raw
	leaf := out.Certificates[0]
	out.Subject = leaf.Subject.DistinguishedName
	out.CommonName = leaf.Subject.CommonName
	out.Organization = leaf.Subject.Organization
	out.Issuer = leaf.Issuer.DistinguishedName
	out.Fingerprint = leaf.Fingerprint
	if len(list) == 0 {
		out.Results = []sighting{}
		return out, nil
	}
	tbs, err := precertTBS(cert)
	if err != nil {
		return out, err
	}
	var issuer []byte
	for _, ca := range chain[1:] {
		if bytes.Equal(ca.RawSubject, cert.RawIssuer) && ca.CheckSignature(cert.SignatureAlgorithm, cert.RawTBSCertificate, cert.Signature) == nil {
			hash := sha256.Sum256(ca.RawSubjectPublicKeyInfo)
			issuer = hash[:]
			break
		}
	}
	out.IssuanceHash = fmt.Sprintf("%x", sha256.Sum256(tbs))
	out.Results = locateReceipts(ctx, list, logs, tbs, issuer, indexedIssuers.candidates(out.Issuer))
	return out, nil
}

// Static SCTs carry an index. Resolve them first when the upload lacks
// an issuer, preserving the original SCT order in the response.
func locateReceipts(ctx context.Context, list []receipt, logs map[string]ctLog, tbs, issuer []byte, hints [][32]byte) []sighting {
	results := make([]sighting, len(list))
	if issuer == nil {
		for i, s := range list {
			l := logs[s.id]
			if l.Monitor == "" {
				continue
			}
			result := l.locate(ctx, s, tbs, nil, nil, -1)
			results[i] = result
			// locate has checked the exact TBS, SCT signature and inclusion proof.
			if result.Proof != nil {
				issuer = result.Entry.Leaf[12:44]
				break
			}
		}
	}
	for i, s := range list {
		if results[i].LogID != "" {
			continue
		}
		l := logs[s.id]
		if issuer == nil && l.ID != "" {
			for _, candidate := range hints {
				if l.verify(s.leaf(tbs, candidate[:]), s.signature) {
					issuer = candidate[:]
					break
				}
			}
		}
		results[i] = l.locate(ctx, s, tbs, issuer, nil, -1)
	}
	return results
}

var locating = make(chan struct{}, 2)

func serveLocate(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" || r.Header.Get("Content-Type") != "application/json" {
		http.Error(w, "Use Locate from CT Explorer.", http.StatusForbidden)
		return
	}
	select {
	case locating <- struct{}{}:
		defer func() { <-locating }()
	default:
		http.Error(w, "Another lookup is running. Try again shortly.", 429)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	var q locateRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2<<20))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&q) != nil || decoder.Decode(new(any)) != io.EOF {
		http.Error(w, "Invalid or oversized lookup.", 400)
		return
	}
	// The two accepted forms are mutually exclusive. Neither supplies a destination.
	certMode := len(q.Certificate) > 0 && q.LogID == "" && q.Hash == "" && q.Index == nil
	hashMode := len(q.Certificate) == 0 && len(q.Issuer) == 0 && q.LogID != "" && q.Hash != ""
	if !certMode && !hashMode {
		http.Error(w, "Provide a certificate or a log ID and leaf hash.", 400)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 60*time.Second)
	defer cancel()
	ctx, trace := withLookupTrace(ctx)
	trace.enableStream(w, r)
	out, err := findCertificate(ctx, q, lookupLogs())
	out.Calls = trace.snapshot()
	mode := "certificate"
	if hashMode {
		mode = "leaf_hash"
	}
	if err != nil {
		report(ctx, "lookup.failed", "reason", "invalid_input", "mode", mode, "durationMs", elapsedMS(trace.start))
		http.Error(w, err.Error(), 400)
		return
	}
	verified := 0
	for _, result := range out.Results {
		if result.Proof != nil {
			verified++
		}
	}
	outcome := "verified"
	switch {
	case ctx.Err() != nil:
		outcome = "interrupted"
	case len(out.Results) == 0:
		outcome = "no_scts"
	case verified == 0:
		outcome = "unverified"
	case verified < len(out.Results):
		outcome = "partial"
	}
	report(ctx, "lookup.completed", "mode", mode, "outcome", outcome, "verified", verified, "total", len(out.Results), "calls", len(out.Calls), "durationMs", elapsedMS(trace.start))
	trace.respond(w, http.StatusOK, out)
}
