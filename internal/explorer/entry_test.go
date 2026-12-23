package explorer

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/json"
	"math/big"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"
)

func TestEntryURL(t *testing.T) {
	for _, test := range []struct{ head, query, want string }{
		{"https://a/get-sth", "9", "https://a/get-entries?start=9&end=9"},
		{"https://a/checkpoint", "255", "https://a/tile/data/000"},
		{"https://a/checkpoint", "256000256", "https://a/tile/data/x001/x000/001"},
		{"https://a/get-sth", "-1", ""}, {"", "1", ""}, {"https://a/checkpoint", "2&x=1", ""},
	} {
		got, _, ok := entryURL(test.head, test.query)
		if got != test.want || ok != (test.want != "") {
			t.Fatal(test, got)
		}
	}
}

func TestEntryFormats(t *testing.T) {
	pub, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	cert := &x509.Certificate{SerialNumber: big.NewInt(42), DNSNames: []string{"example.test"}, NotBefore: time.Unix(0, 0), NotAfter: time.Unix(3600, 0)}
	der, err := x509.CreateCertificate(rand.Reader, cert, cert, pub, key)
	if err != nil {
		t.Fatal(err)
	}
	vector := func(b []byte) []byte {
		return append([]byte{byte(len(b) >> 16), byte(len(b) >> 8), byte(len(b))}, b...)
	}
	var tile []byte
	for i, kind := range []string{"Certificate", "Precertificate"} {
		leaf := make([]byte, 10)
		leaf[9] = byte(i)
		var extra []byte
		if i == 0 {
			leaf = append(leaf, vector(der)...)
		} else {
			leaf = append(leaf, make([]byte, 32)...)
			leaf = append(leaf, vector([]byte("test TBS"))...)
			extra = vector(der)
		}
		leaf = append(leaf, 0, 0)
		tile = append(tile, leaf...)
		tile = append(tile, extra...)
		tile = append(tile, 0, 0)
		raw, _ := json.Marshal(map[string]any{"entries": []any{map[string]any{"leaf_input": append([]byte{0, 0}, leaf...), "extra_data": append(extra, 0, 0, 0)}}})
		a, err := readEntry(raw, uint64(i), false)
		if err != nil || a.Kind != kind || a.Serial != "2a" || a.Names[0] != "example.test" {
			t.Fatal(err, a.Kind)
		}
		b, err := readEntry(tile, uint64(i), true)
		if err != nil || a.LeafHash != b.LeafHash || a.Fingerprint != b.Fingerprint {
			t.Fatal(err)
		}
		for format, data := range map[string][]byte{"json": raw, "tile": tile} {
			req := httptest.NewRequest("POST", "http://localhost:8080/ct-api/decode?format="+format+"&count=1&index="+strconv.Itoa(i), bytes.NewReader(data))
			req.Header.Set("Content-Type", "application/octet-stream")
			w := httptest.NewRecorder()
			NewHandler(0, "local").ServeHTTP(w, req)
			var page []entry
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &page) != nil || len(page) != 1 || page[0].Index != uint64(i) || page[0].LeafHash != a.LeafHash || page[0].Serial != a.Serial {
				t.Fatalf("import %s: %d %s", format, w.Code, w.Body.String())
			}
		}
		for j := 0; j < len(tile); j++ {
			if _, err = readEntry(tile[:j], uint64(i), true); err == nil {
				t.Fatal("accepted truncated tile", j)
			}
		}
	}
}

func TestIndependentCurves(t *testing.T) {
	signer, err := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	subject, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	template := &x509.Certificate{SerialNumber: big.NewInt(123), SignatureAlgorithm: x509.ECDSAWithSHA256, NotBefore: time.Unix(0, 0), NotAfter: time.Unix(3600, 0)}
	issue := func(pub *ecdsa.PublicKey, key *ecdsa.PrivateKey) []byte {
		t.Helper()
		cert, err := x509.CreateCertificate(rand.Reader, template, template, pub, key)
		if err != nil {
			t.Fatal(err)
		}
		return cert
	}
	issuer := issue(&signer.PublicKey, signer)
	leaf := issue(&subject.PublicKey, signer)
	wrong := issue(&subject.PublicKey, subject)
	vector := func(b []byte) []byte {
		return append([]byte{byte(len(b) >> 16), byte(len(b) >> 8), byte(len(b))}, b...)
	}
	for _, pre := range []bool{true, false} {
		header := make([]byte, 10)
		var extra []byte
		body := leaf
		if pre {
			header[9] = 1
			header = append(header, make([]byte, 32)...)
			body = []byte("TBS")
			extra = vector(leaf)
		}
		record := append(append(header, vector(body)...), 0, 0)
		tile := append(append(record, extra...), 0, 0)
		e, err := readEntry(tile, 0, true)
		if err != nil || e.Curve != "P-256" || e.SigningCurve != "" {
			t.Fatalf("tile %v %q %q", err, e.Curve, e.SigningCurve)
		}
		for _, tc := range []struct {
			chain []byte
			want  string
		}{{vector(issuer), "P-384"}, {vector(wrong), ""}, {nil, ""}} {
			data, _ := json.Marshal(map[string]any{"entries": []any{map[string]any{"leaf_input": append([]byte{0, 0}, record...), "extra_data": append(extra, vector(tc.chain)...)}}})
			e, err := readEntry(data, 0, false)
			if err != nil || e.Algorithm != "ECDSA-SHA256" || e.PublicKeyAlgorithm != "ECDSA" || e.Curve != "P-256" || e.SigningCurve != tc.want {
				t.Fatalf("pre %t: %v %q %q %q", pre, err, e.Algorithm, e.Curve, e.SigningCurve)
			}
		}
	}
}

func TestSubmittedIssuerPath(t *testing.T) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	issue := func(name string, parent *x509.Certificate) *x509.Certificate {
		t.Helper()
		ca := &x509.Certificate{SerialNumber: big.NewInt(1), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign}
		ca.Subject.CommonName = name
		if parent == nil {
			parent = ca
		}
		der, err := x509.CreateCertificate(rand.Reader, ca, parent, &key.PublicKey, key)
		if err != nil {
			t.Fatal(err)
		}
		cert, err := x509.ParseCertificate(der)
		if err != nil {
			t.Fatal(err)
		}
		return cert
	}
	root := issue("Root", nil)
	intermediate := issue("Intermediate", root)
	leaf := issue("Leaf", intermediate)
	vec := func(b []byte) []byte { return append([]byte{0, byte(len(b) >> 8), byte(len(b))}, b...) }
	chain := vec(append(vec(intermediate.Raw), vec(root.Raw)...))
	record := append(append(make([]byte, 10), vec(leaf.Raw)...), 0, 0)
	data, _ := json.Marshal(map[string]any{"entries": []any{map[string]any{"leaf_input": append([]byte{0, 0}, record...), "extra_data": chain}}})
	e, err := readEntry(data, 0, false)
	if err != nil || len(e.IssuerPath) != 2 || e.IssuerPath[0].PublicKey != "ECDSA · P-256" || e.IssuerPath[0].Name != "Intermediate" || e.IssuerPath[0].Root || !e.IssuerPath[1].Root {
		t.Fatalf("%v %+v", err, e.IssuerPath)
	}
	a, b := sha256.Sum256(intermediate.Raw), sha256.Sum256(root.Raw)
	tile := append(append(record, 0, 64), append(a[:], b[:]...)...)
	static, err := readEntry(tile, 0, true)
	if err != nil || len(static.IssuerPath) != 2 || static.IssuerPath[0].Fingerprint != e.IssuerPath[0].Fingerprint || static.IssuerPath[1].Fingerprint != e.IssuerPath[1].Fingerprint || static.IssuerPath[1].Root {
		t.Fatalf("%v %+v", err, static.IssuerPath)
	}
	if submittedPath(leaf, cursor{b: vec(vec(root.Raw))}, nil, false) != nil {
		t.Fatal("mismatched parent")
	}
}
