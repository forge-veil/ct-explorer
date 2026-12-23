package explorer

import (
	"bytes"
	"crypto/sha256"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"

	"golang.org/x/mod/sumdb/tlog"
)

// Bundles never select a destination or a verification key. Reconstruct the
// claims from the bytes and the local directory, without making network calls.
type proofBundle struct {
	Format         string
	CertificateDER []byte `json:",omitempty"`
	Fingerprint    string `json:",omitempty"`
	Proofs         []bundleProof
}
type bundleProof struct {
	LogID     string
	LeafInput []byte
	Proof     evidence
}
type verifiedPosition struct {
	Log         string
	Index, Size int64
	Leaf, Root  tlog.Hash
	Timestamp   uint64
}
type bundleReport struct {
	Fingerprint string `json:",omitempty"`
	Verified    []verifiedPosition
}

// VerifyEvidence checks a saved bundle against the bundled directory offline.
func VerifyEvidence(r io.Reader) (bundleReport, error) {
	return verifyBundle(r, lookupLogs())
}

func verifyBundle(r io.Reader, logs map[string]ctLog) (bundleReport, error) {
	var b proofBundle
	var out bundleReport
	invalid := func(msg string) (bundleReport, error) { return bundleReport{}, errors.New(msg) }
	limited := &io.LimitedReader{R: r, N: (8 << 20) + 1}
	dec := json.NewDecoder(limited)
	dec.DisallowUnknownFields()
	if dec.Decode(&b) != nil || dec.Decode(new(any)) != io.EOF || limited.N == 0 ||
		b.Format != "ct-explorer/v1" || len(b.Proofs) == 0 || len(b.Proofs) > 16 {
		return invalid("Expected a CT Explorer v1 evidence bundle up to 8 MiB.")
	}
	var tbs []byte
	var stamps []receipt
	if len(b.CertificateDER) > 0 {
		cert, err := x509.ParseCertificate(b.CertificateDER)
		if err != nil || b.Fingerprint != fmt.Sprintf("%x", sha256.Sum256(b.CertificateDER)) {
			return invalid("Certificate fingerprint mismatch or invalid certificate.")
		}
		out.Fingerprint = b.Fingerprint
		stamps, err = receipts(cert)
		if err != nil || len(stamps) == 0 {
			return invalid("Missing or invalid embedded timestamps.")
		}
		tbs, err = precertTBS(cert)
		if err != nil {
			return invalid("Cannot reconstruct the logged certificate.")
		}
	} else if b.Fingerprint != "" || len(b.Proofs) != 1 {
		return invalid("A certificate is required for this bundle.")
	}
	seen := map[string]bool{}
	for _, item := range b.Proofs {
		l, ok := logs[item.LogID]
		if !ok || l.ID != item.LogID {
			return invalid("Unknown log. Check the bundled log directory.")
		}
		p := item.Proof
		pos := fmt.Sprintf("%s/%d", l.ID, p.Index)
		if seen[pos] {
			return invalid("Duplicate log position.")
		}
		seen[pos] = true
		if p.Index < 0 || p.Index >= p.Size || len(p.Path) > 53 || !l.checkHead(p) {
			return invalid("Invalid position or signed tree head.")
		}
		leaf := item.LeafInput
		if len(leaf) < 12 || tlog.RecordHash(leaf) != p.Leaf || tlog.CheckRecord(p.Path, p.Size, p.Root, p.Index, p.Leaf) != nil {
			return invalid("The leaf or audit path does not match the signed root.")
		}
		if p.SCTVerified != (tbs != nil) {
			return invalid("Inconsistent certificate and SCT evidence.")
		}
		if tbs != nil {
			match := false
			for _, s := range stamps {
				if s.id == l.ID && len(leaf) >= 44 && (l.Monitor == "" || s.index() == p.Index) &&
					bytes.Equal(leaf, s.leaf(tbs, leaf[12:44])) && l.verify(leaf, s.signature) {
					match = true
					break
				}
			}
			if !match {
				return invalid("Embedded SCT does not match the logged leaf.")
			}
		}
		out.Verified = append(out.Verified, verifiedPosition{l.Name, p.Index, p.Size, p.Leaf, p.Root, p.Timestamp})
	}
	return out, nil
}
func serveEvidence(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" || r.Header.Get("Content-Type") != "application/json" {
		http.Error(w, "Use a JSON evidence bundle.", 400)
		return
	}
	result, err := verifyBundle(http.MaxBytesReader(w, r.Body, 8<<20), lookupLogs())
	if err != nil {
		http.Error(w, err.Error(), 400)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(result)
}
