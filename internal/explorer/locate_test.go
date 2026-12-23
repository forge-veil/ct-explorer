package explorer

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/asn1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"golang.org/x/mod/sumdb/tlog"
)

func TestLocateSafety(t *testing.T) {
	old := client.Transport
	defer func() { client.Transport = old }()
	client.Transport = mockSource(func(r *http.Request) (*http.Response, error) {
		t.Fatalf("unexpected outbound request %s", r.URL)
		return nil, nil
	})
	const local = "http://localhost:8080"
	var logID string
	for id := range lookupLogs() {
		logID = id
		break
	}
	valid := fmt.Sprintf(`{"LogID":%q,"Hash":%q}`, logID, strings.Repeat("a", 64))
	for _, tc := range []struct {
		host, origin, body string
		status             int
	}{
		{local, "https://other.test", valid, 403},
		{local, "", valid, 403},
		{"http://other.test", "http://other.test", valid, 403},
		{local, local, `{"Domain":"example.org"}`, 400},
		{local, local, `{"domain":"example.org",` + valid[1:], 400},
		{local, local, `{"URL":"https://example.org/",` + valid[1:], 400},
		{local, local, valid + `{}`, 400},
		{local, local, `{"Certificate":"YQ==",` + valid[1:], 400},
		{local, local, `{"LogID":"https://example.org","Hash":"bad"}`, 400},
	} {
		r := httptest.NewRequest("POST", tc.host+"/ct-api/locate", strings.NewReader(tc.body))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Origin", tc.origin)
		w := httptest.NewRecorder()
		NewHandler(0, "local").ServeHTTP(w, r)
		if w.Code != tc.status {
			t.Errorf("%s: got %d, want %d", tc.body, w.Code, tc.status)
		}
	}
	for _, path := range []string{"/ct-api/list", "/ct-api/head/google_argon2026h2", "/ct-api/index"} {
		r := httptest.NewRequest("GET", local+path, nil)
		r.Header.Set("Sec-Fetch-Site", "cross-site")
		w := httptest.NewRecorder()
		NewHandler(0, "local").ServeHTTP(w, r)
		if w.Code != 403 {
			t.Errorf("%s: %d", path, w.Code)
		}
	}
	if (receipt{extensions: []byte{0, 0, 5, 1, 0, 0, 0, 2}}).index() != 1<<32+2 {
		t.Fatal("truncated static index")
	}
}

func TestLocate(t *testing.T) {
	for _, static := range []bool{false, true} {
		t.Run(fmt.Sprint("static=", static), func(t *testing.T) {
			key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
			if err != nil {
				t.Fatal(err)
			}
			pub, _ := x509.MarshalPKIXPublicKey(&key.PublicKey)
			id := sha256.Sum256(pub)
			b64 := base64.StdEncoding.EncodeToString
			l := ctLog{Name: "fixture", Key: b64(pub), ID: b64(id[:]), URL: "https://test.invalid/"}
			base := "https://test.invalid/"
			head := base + "ct/v1/get-sth"
			if static {
				l.Monitor = base
				l.Submission = base
				head = base + "checkpoint"
			}
			sources["/ct-api/head/fixture"] = head
			defer delete(sources, "/ct-api/head/fixture")
			vec := func(b []byte) []byte { return append(binary.BigEndian.AppendUint16(nil, uint16(len(b))), b...) }
			signWith := func(key *ecdsa.PrivateKey, msg []byte) []byte {
				d := sha256.Sum256(msg)
				sig, err := ecdsa.SignASN1(rand.Reader, key, d[:])
				if err != nil {
					t.Fatal(err)
				}
				return append([]byte{4, 3}, vec(sig)...)
			}
			sign := func(msg []byte) []byte { return signWith(key, msg) }
			cert := &x509.Certificate{SerialNumber: big.NewInt(1), NotBefore: time.Unix(0, 0), NotAfter: time.Unix(1000, 0), DNSNames: []string{"example.test"}}
			issue := func() []byte {
				der, err := x509.CreateCertificate(rand.Reader, cert, cert, &key.PublicKey, key)
				if err != nil {
					t.Fatal(err)
				}
				return der
			}
			ca := issue()
			parsed, _ := x509.ParseCertificate(ca)
			plain, err := findCertificate(context.Background(), locateRequest{Certificate: ca}, nil)
			if err != nil || len(plain.Results) != 0 || len(plain.Certificates) != 1 || plain.Certificates[0].Serial != "1" || plain.Certificates[0].DNS[0] != "example.test" || plain.Certificates[0].PublicKey != "ECDSA · P-256" {
				t.Fatal("missing standalone certificate fields", plain, err)
			}
			ext := []byte{}
			if static {
				ext = []byte{0, 0, 5, 0, 0, 0, 0, 1}
			}
			leaf := append(make([]byte, 11), 1)
			leaf = append(leaf, id[:]...)
			leaf = append(leaf, 0)
			leaf = append(leaf, vec(parsed.RawTBSCertificate)...)
			leaf = append(leaf, vec(ext)...)
			stamp := append([]byte{0}, id[:]...)
			stamp = append(stamp, leaf[2:10]...)
			stamp = append(stamp, vec(ext)...)
			stamp = append(stamp, sign(leaf)...)
			encoded, _ := asn1.Marshal(vec(vec(stamp)))
			cert.ExtraExtensions = []pkix.Extension{{Id: sctOID, Value: encoded}}
			final := issue()
			finalLeaf := append(make([]byte, 11), vec(final)...)
			finalLeaf = append(finalLeaf, 0, 0, 0, 0)
			finalEntry, err := readEntry(finalLeaf, 0, true)
			if err != nil || finalEntry.IssuanceHash == "" {
				t.Fatal("missing final certificate issuance hash", err)
			}
			extra := append([]byte{0}, vec(ca)...)
			extra = append(extra, 0, 0, 0)
			h := tlog.RecordHash(leaf)
			sibling := tlog.RecordHash([]byte("sibling"))
			root := tlog.NodeHash(sibling, h)
			msg := binary.BigEndian.AppendUint64([]byte{0, 1}, 12345)
			msg = binary.BigEndian.AppendUint64(msg, 2)
			signature := sign(append(msg, root[:]...))
			classicSig := signature
			old := client.Transport
			defer func() { client.Transport = old }()
			badProof, badHead := false, false
			client.Transport = mockSource(func(r *http.Request) (*http.Response, error) {
				var data []byte
				sig := bytes.Clone(signature)
				if badHead {
					sig[6] ^= 1
				}
				other := sibling
				if badProof {
					other[0] ^= 1
				}
				switch r.URL.Path {
				case "/ct/v1/get-sth":
					if static {
						sig = classicSig
					}
					data, _ = json.Marshal(map[string]any{"tree_size": 2, "timestamp": 12345, "sha256_root_hash": root, "tree_head_signature": sig})
				case "/ct/v1/get-proof-by-hash":
					if r.URL.Query().Get("hash") != h.String() {
						t.Fatal(r.URL)
					}
					data, _ = json.Marshal(map[string]any{"leaf_index": 1, "audit_path": []tlog.Hash{other}})
				case "/ct/v1/get-entries":
					data, _ = json.Marshal(map[string]any{"entries": []any{map[string]any{"leaf_input": leaf, "extra_data": extra}}})
				case "/checkpoint":
					kid := sha256.Sum256(append([]byte("test.invalid\n\x05"), id[:]...))
					note := binary.BigEndian.AppendUint64(kid[:4:4], 12345)
					data = []byte(fmt.Sprintf("test.invalid\n2\n%s\n\n— test.invalid %s\n", root.String(), b64(append(note, sig...))))
				case "/tile/data/000.p/2":
					row := append(bytes.Clone(leaf[2:]), extra[:len(extra)-1]...)
					data = append(row, row...)
				case "/tile/0/000.p/2":
					data = append(other[:], h[:]...)
				default:
					t.Fatal(r.URL)
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(data))}, nil
			})
			check := func(q locateRequest, success bool) {
				t.Helper()
				ctx, trace := withLookupTrace(context.Background())
				resp, err := findCertificate(ctx, q, map[string]ctLog{l.ID: l})
				calls := trace.snapshot()
				if success && len(calls) < 3 {
					t.Errorf("missing log requests: %+v", calls)
				}
				for i, call := range calls {
					if call.Method != "GET" || call.Status != "200" || !strings.HasPrefix(call.Target, base) || call.DurationMS < 0 || i > 0 && call.StartMS < calls[i-1].StartMS {
						t.Errorf("bad request trace: %+v", calls)
					}
				}
				if err != nil || len(resp.Results) != 1 {
					t.Fatal(err)
				}
				s := resp.Results[0]
				if success && s.Proof != nil {
					b := proofBundle{Format: "ct-explorer/v1", CertificateDER: resp.CertificateDER, Proofs: []bundleProof{{s.LogID, s.Entry.Leaf, *s.Proof}}}
					if len(q.Certificate) > 0 {
						b.Fingerprint = resp.Fingerprint
						if s.SCTStatus != "verified" {
							t.Fatal("SCT not evaluated")
						}
					}
					testBundle(t, b, l)
				}
				if success && s.Proof != nil && s.Proof.SCTVerified != (len(q.Certificate) > 0) {
					t.Fatal("unexpected SCT verification status")
				}
				if success && s.Entry != nil && s.Entry.Kind == "Precertificate" && s.Entry.IssuanceHash != finalEntry.IssuanceHash {
					t.Fatal("precertificate and final certificate do not match")
				}
				if success && (s.Proof == nil || s.Entry.Index != 1 || s.Proof.Root != root) || !success && (s.Error == "" || s.Proof != nil) {
					t.Fatalf("unexpected result %+v", s)
				}
			}
			q := locateRequest{Certificate: final}
			check(q, static)
			if static {
				// A classic log appears first in the certificate. Give it a
				// distinct signing key but the same timestamp, extensions and tree.
				second, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
				if err != nil {
					t.Fatal(err)
				}
				pub2, _ := x509.MarshalPKIXPublicKey(&second.PublicKey)
				id2 := sha256.Sum256(pub2)
				classic := ctLog{Name: "classic-fixture", ID: b64(id2[:]), Key: b64(pub2), URL: base}
				sources["/ct-api/head/"+classic.Name] = base + "ct/v1/get-sth"
				defer delete(sources, "/ct-api/head/"+classic.Name)
				classicSig = signWith(second, append(msg, root[:]...))
				first := append([]byte{0}, id2[:]...)
				first = append(first, leaf[2:10]...)
				first = append(first, vec(ext)...)
				first = append(first, signWith(second, leaf)...)
				pair, _ := asn1.Marshal(vec(append(vec(first), vec(stamp)...)))
				cert.ExtraExtensions[0].Value = pair
				mixed := locateRequest{Certificate: issue()}
				both := map[string]ctLog{classic.ID: classic, l.ID: l}
				out, err := findCertificate(context.Background(), mixed, both)
				if err != nil || len(out.Results) != 2 || out.Results[0].LogID != classic.ID || out.Results[0].Proof == nil || out.Results[1].Proof == nil {
					t.Fatalf("mixed logs: %+v %v", out, err)
				}
				badProof = true
				out, err = findCertificate(context.Background(), mixed, both)
				if err != nil || !strings.HasPrefix(out.Results[0].Error, "Add the issuing") || out.Results[1].Proof != nil {
					t.Fatalf("reused invalid proof: %+v %v", out, err)
				}
				badProof = false
			} else {
				var hints issuerHints
				wrong := bytes.Clone(leaf)
				wrong[12] ^= 1
				row := entry{Issuer: "Example CA", Kind: "Precertificate", Leaf: wrong}
				hints.remember([]entry{row})
				lookup := func() sighting {
					list := []receipt{{id: l.ID, timestamp: leaf[2:10], extensions: ext, signature: sign(leaf)}}
					return locateReceipts(context.Background(), list, map[string]ctLog{l.ID: l}, parsed.RawTBSCertificate, nil, hints.candidates(row.Issuer))[0]
				}
				if r := lookup(); !strings.HasPrefix(r.Error, "Add the issuing") {
					t.Fatalf("wrong issuer hint: %+v", r)
				}
				row.Leaf = leaf
				hints.remember([]entry{row, row})
				if r := lookup(); r.Proof == nil || len(hints.candidates(row.Issuer)) != 2 {
					t.Fatalf("local hint: %+v", r)
				}
			}
			altered := bytes.Clone(final)
			pos := bytes.Index(altered, stamp)
			if pos < 0 {
				t.Fatal("missing SCT fixture")
			}
			altered[pos+len(stamp)-1] ^= 1
			check(locateRequest{Certificate: altered, Issuer: ca}, false)
			q.Issuer = ca
			check(q, true)
			block := func(b []byte) []byte { return pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: b}) }
			bundle := locateRequest{Certificate: append(block(final), block(ca)...)}
			check(bundle, true)
			inspected, err := findCertificate(context.Background(), bundle, nil)
			if err != nil || len(inspected.Certificates) != 2 || inspected.Certificates[0].Fingerprint != fmt.Sprintf("%x", sha256.Sum256(final)) || inspected.Certificates[1].Fingerprint != plain.Fingerprint {
				t.Fatal("wrong certificate chain", err)
			}
			idx := int64(1)
			check(locateRequest{Hash: fmt.Sprintf("%x", h[:]), LogID: l.ID, Index: &idx}, true)
			badProof = true
			check(q, false)
			badProof = false
			badHead = true
			check(q, false)
		})
	}
}
