package explorer

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// A Static CT data tile groups 256 consecutive entries. Only request full tiles.
func entryURL(head, index string) (string, uint64, bool) {
	i, err := strconv.ParseUint(index, 10, 53)
	if err != nil {
		return "", 0, false
	}
	if base, ok := strings.CutSuffix(head, "checkpoint"); ok {
		n := i / 256
		path := fmt.Sprintf("%03d", n%1000)
		for n >= 1000 {
			n /= 1000
			path = fmt.Sprintf("x%03d/", n%1000) + path
		}
		return base + "tile/data/" + path, i, true
	}
	if base, ok := strings.CutSuffix(head, "get-sth"); ok {
		return fmt.Sprintf("%sget-entries?start=%d&end=%d", base, i, i), i, true
	}
	return "", 0, false
}

// IssuerPath follows the submitted chain, nearest issuer first. These
// supplementary records do not establish browser trust or CT inclusion.
type issuerRef struct {
	PublicKey   string `json:",omitempty"`
	Fingerprint string
	Name        string `json:",omitempty"`
	Root        bool   `json:",omitempty"`
}

func submittedPath(child *x509.Certificate, extra cursor, refs []byte, static bool) []issuerRef {
	const maxDepth = 12
	var path []issuerRef
	if static {
		if len(refs) > maxDepth*32 {
			return nil
		}
		for len(refs) >= 32 {
			path = append(path, issuerRef{Fingerprint: fmt.Sprintf("%x", refs[:32])})
			refs = refs[32:]
		}
		return path
	}
	chain := cursor{b: extra.vector(3)}
	if extra.bad || len(extra.b) != 0 {
		return nil
	}
	for len(chain.b) > 0 {
		if len(path) >= maxDepth {
			return nil
		}
		der := chain.vector(3)
		if chain.bad {
			return nil
		}
		ca, err := x509.ParseCertificate(der)
		if err != nil || !ca.IsCA || !bytes.Equal(child.RawIssuer, ca.RawSubject) {
			return nil
		}
		name := ca.Subject.CommonName
		if name == "" {
			name = ca.Subject.String()
		}
		if len(name) > 256 {
			name = ""
		}
		root := len(chain.b) == 0 && isRootCA(ca)
		path = append(path, issuerRef{Fingerprint: fmt.Sprintf("%x", sha256.Sum256(der)), Name: name, Root: root, PublicKey: describePublicKey(ca)})
		child = ca
	}
	return path
}

type entry struct {
	IssuerPath                                                   []issuerRef `json:",omitempty"`
	Index                                                        uint64
	PublicKeyHash                                                string   `json:",omitempty"`
	OtherNames                                                   []string `json:",omitempty"`
	IssuanceHash                                                 string   `json:",omitempty"`
	Kind, Timestamp, LeafHash                                    string
	DER, Leaf                                                    []byte
	Subject, Issuer, Serial, From, Until, Fingerprint, Algorithm string
	Names                                                        []string
	PublicKeyAlgorithm, Curve, SigningCurve                      string
}

var malformed = errors.New("invalid CT entry")

type cursor struct {
	b   []byte
	bad bool
}

func (c *cursor) take(n int) []byte {
	if c.bad || n > len(c.b) {
		c.bad = true
		return nil
	}
	v := c.b[:n]
	c.b = c.b[n:]
	return v
}
func (c *cursor) vector(size int) []byte {
	n := 0
	for _, b := range c.take(size) {
		n = n*256 + int(b)
	}
	return c.take(n)
}

// RFC 6962 extra_data contains a length-prefixed chain after any
// precertificate. Static tiles only carry references to the chain.
func signingCurve(cert *x509.Certificate, extra cursor) string {
	if !strings.HasPrefix(cert.SignatureAlgorithm.String(), "ECDSA-") {
		return ""
	}
	chain := cursor{b: extra.vector(3)}
	if extra.bad || len(extra.b) != 0 {
		return ""
	}
	der := chain.vector(3)
	if chain.bad {
		return ""
	}
	issuer, err := x509.ParseCertificate(der)
	if err != nil {
		return ""
	}
	key, ok := issuer.PublicKey.(*ecdsa.PublicKey)
	if !ok || issuer.CheckSignature(cert.SignatureAlgorithm, cert.RawTBSCertificate, cert.Signature) != nil {
		return ""
	}
	return key.Curve.Params().Name
}

func readEntry(data []byte, index uint64, static bool) (entry, error) {
	var e entry
	var extra cursor
	count := uint64(0)
	if static {
		count = index % 256
	} else {
		var r struct {
			Entries []struct {
				Leaf  []byte `json:"leaf_input"`
				Extra []byte `json:"extra_data"`
			} `json:"entries"`
		}
		if json.Unmarshal(data, &r) != nil || len(r.Entries) != 1 {
			return e, malformed
		}
		b := r.Entries[0].Leaf
		if len(b) < 2 || b[0] != 0 || b[1] != 0 {
			return e, malformed
		}
		data = b[2:]
		extra.b = r.Entries[0].Extra
	}
	c := cursor{b: data}
	for i := uint64(0); i <= count; i++ {
		start := c.b
		header := c.take(10)
		if c.bad || header[8] != 0 || header[9] > 1 {
			return e, malformed
		}
		pre := header[9] == 1
		if pre {
			c.take(32)
		}
		der := c.vector(3)
		logged := der
		if len(der) == 0 {
			return e, malformed
		}
		c.vector(2)
		length := len(start) - len(c.b)
		if pre {
			if static {
				der = c.vector(3)
			} else {
				der = extra.vector(3)
			}
		}
		var refs []byte
		if static {
			refs = c.vector(2)
			if len(refs)%32 != 0 {
				return e, malformed
			}
		} else if len(c.b) != 0 {
			return e, malformed
		}
		if c.bad || len(der) == 0 {
			return e, malformed
		}
		if i < count {
			continue
		}
		e.Index = index
		e.Kind = "Certificate"
		if pre {
			e.Kind = "Precertificate"
			// The logged TBS is independent of the supplementary certificate.
			e.IssuanceHash = fmt.Sprintf("%x", sha256.Sum256(logged))
		}
		e.Timestamp = time.UnixMilli(int64(binary.BigEndian.Uint64(header))).UTC().Format(time.RFC3339Nano)
		e.Leaf = append([]byte{0, 0}, start[:length]...)
		e.LeafHash = fmt.Sprintf("%x", sha256.Sum256(append([]byte{0}, e.Leaf...)))
		e.DER = der
		e.Fingerprint = fmt.Sprintf("%x", sha256.Sum256(der))
		if cert, err := x509.ParseCertificate(der); err == nil {
			if !pre {
				for _, extension := range cert.Extensions {
					if extension.Id.Equal(sctOID) {
						if tbs, err := precertTBS(cert); err == nil {
							e.IssuanceHash = fmt.Sprintf("%x", sha256.Sum256(tbs))
						}
						break
					}
				}
			}
			e.Subject = cert.Subject.String()
			e.Issuer = cert.Issuer.String()
			e.IssuerPath = submittedPath(cert, extra, refs, static)
			e.Names = cert.DNSNames
			e.PublicKeyHash = fmt.Sprintf("%x", sha256.Sum256(cert.RawSubjectPublicKeyInfo))
			e.OtherNames = otherNames(cert)
			e.Serial = cert.SerialNumber.Text(16)
			e.Algorithm = cert.SignatureAlgorithm.String()
			e.PublicKeyAlgorithm = cert.PublicKeyAlgorithm.String()
			if key, ok := cert.PublicKey.(*ecdsa.PublicKey); ok {
				e.Curve = key.Curve.Params().Name
			}
			if !static {
				e.SigningCurve = signingCurve(cert, extra)
			}
			e.From = cert.NotBefore.UTC().Format(time.RFC3339)
			e.Until = cert.NotAfter.UTC().Format(time.RFC3339)
		}
	}
	return e, nil
}

// RFC 6962 can return fewer records than requested. A static response always
// begins at its tile boundary, even if the requested page starts later.
func readPage(data []byte, first uint64, static bool, count int) ([]entry, error) {
	if count < 1 || count > 32 {
		return nil, malformed
	}
	return decodeRange(data, first, static, count)
}

// Server indexing can consume an entire tile or RFC response in one pass.
func decodeRange(data []byte, first uint64, static bool, count int) ([]entry, error) {
	if count < 1 || count > 256 {
		return nil, malformed
	}
	var r struct {
		Entries []json.RawMessage `json:"entries"`
	}
	if !static {
		if json.Unmarshal(data, &r) != nil || len(r.Entries) == 0 || len(r.Entries) > 256 {
			return nil, malformed
		}
		count = min(count, len(r.Entries))
	} else {
		count = min(count, 256-int(first%256))
	}
	result := make([]entry, 0, count)
	for i := 0; i < count; i++ {
		raw := data
		if !static {
			raw = append([]byte(`{"entries":[`), r.Entries[i]...)
			raw = append(raw, ']', '}')
		}
		record, err := readEntry(raw, first+uint64(i), static)
		if err != nil {
			return nil, err
		}
		result = append(result, record)
	}
	return result, nil
}
