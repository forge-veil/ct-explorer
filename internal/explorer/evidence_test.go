package explorer

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func testBundle(t *testing.T, b proofBundle, l ctLog) {
	t.Helper()
	raw, err := json.Marshal(b)
	if err != nil {
		t.Fatal(err)
	}
	logs := map[string]ctLog{l.ID: l}
	out, err := verifyBundle(bytes.NewReader(raw), logs)
	if err != nil || len(out.Verified) != 1 || out.Verified[0].Index != 1 || out.Fingerprint != b.Fingerprint {
		t.Fatal("replay failed", out, err)
	}
	for _, change := range []func(*bundleProof){
		func(p *bundleProof) { p.LeafInput[2] ^= 1 },
		func(p *bundleProof) { p.Proof.Path[0][0] ^= 1 },
		func(p *bundleProof) { p.Proof.Signature[5] ^= 1 },
		func(p *bundleProof) { p.Proof.Index = 0 },
		func(p *bundleProof) { p.Proof.SCTVerified = !p.Proof.SCTVerified },
		func(p *bundleProof) { p.LogID = "untrusted" },
	} {
		var altered proofBundle
		if err := json.Unmarshal(raw, &altered); err != nil {
			t.Fatal(err)
		}
		change(&altered.Proofs[0])
		data, _ := json.Marshal(altered)
		if _, err := verifyBundle(bytes.NewReader(data), logs); err == nil {
			t.Fatal("accepted altered evidence")
		}
	}
}
func TestEvidenceInput(t *testing.T) {
	for _, body := range []string{"{}", `{"Format":"ct-explorer/v1","Proofs":[]}`, `{"Format":"ct-explorer/v1","Proofs":[{}],"url":"https://example.org"}`} {
		r := httptest.NewRequest("POST", "http://localhost:8080/ct-api/evidence", strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Origin", "http://localhost:8080")
		w := httptest.NewRecorder()
		explorerRoutes(false, "local").ServeHTTP(w, r)
		if w.Code != http.StatusBadRequest {
			t.Fatal(w.Code)
		}
	}
}
