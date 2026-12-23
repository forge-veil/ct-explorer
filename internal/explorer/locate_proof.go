package explorer

import (
	"context"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"golang.org/x/mod/sumdb/tlog"
)

type evidence struct {
	SCTVerified bool `json:",omitempty"`
	Index       int64
	Size        int64
	Root        tlog.Hash
	Leaf        tlog.Hash
	Path        tlog.RecordProof
	Timestamp   uint64
	Signature   []byte
}

func logRead(ctx context.Context, endpoint string, maxBytes int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", endpoint, nil)
	if err != nil {
		return nil, err
	}
	finish := beginCall(ctx, "GET", endpoint)
	status := "Failed"
	defer func() { finish(status) }()
	resp, err := client.Do(req)
	if err != nil {
		return nil, errors.New("Log unreachable. Try again later.")
	}
	defer resp.Body.Close()
	status = strconv.Itoa(resp.StatusCode)
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("Log returned HTTP %d for %s.", resp.StatusCode, req.URL.Path)
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
	if err != nil || int64(len(b)) > maxBytes {
		status += " · Read failed"
		return nil, malformed
	}
	return b, nil
}

// RFC 6962 uses TLS DigitallySigned for both the SCT and tree head.
func (l ctLog) verify(message, signature []byte) bool {
	if len(signature) < 5 || signature[0] != 4 || int(binary.BigEndian.Uint16(signature[2:])) != len(signature)-4 {
		return false
	}
	key, err := base64.StdEncoding.DecodeString(l.Key)
	if err != nil || tlog.Hash(sha256.Sum256(key)).String() != l.ID {
		return false
	}
	pub, err := x509.ParsePKIXPublicKey(key)
	if err != nil {
		return false
	}
	algo := x509.ECDSAWithSHA256
	if signature[1] == 1 {
		algo = x509.SHA256WithRSA
	} else if signature[1] != 3 {
		return false
	}
	c := x509.Certificate{PublicKey: pub}
	return c.CheckSignature(algo, message, signature[4:]) == nil
}
func (l ctLog) checkHead(p evidence) bool {
	if p.Size <= 0 || p.Size >= 1<<53 {
		return false
	}
	msg := binary.BigEndian.AppendUint64([]byte{0, 1}, p.Timestamp)
	msg = binary.BigEndian.AppendUint64(msg, uint64(p.Size))
	return l.verify(append(msg, p.Root[:]...), p.Signature)
}
func (l ctLog) head(ctx context.Context) (evidence, error) {
	var p evidence
	b, err := logRead(ctx, sources["/ct-api/head/"+l.Name], 65536)
	if err != nil {
		return p, err
	}
	if l.Monitor == "" {
		var h struct {
			Size      int64     `json:"tree_size"`
			Root      tlog.Hash `json:"sha256_root_hash"`
			Timestamp uint64
			Signature []byte `json:"tree_head_signature"`
		}
		if json.Unmarshal(b, &h) == nil {
			p.Size, p.Root, p.Timestamp, p.Signature = h.Size, h.Root, h.Timestamp, h.Signature
			if l.checkHead(p) {
				return p, nil
			}
		}
	} else {
		lines := strings.Split(string(b), "\n")
		origin := strings.TrimSuffix(strings.TrimPrefix(l.Submission, "https://"), "/")
		if len(lines) >= 5 && lines[0] == origin && lines[3] == "" {
			p.Size, _ = strconv.ParseInt(lines[1], 10, 64)
			root, err := tlog.ParseHash(lines[2])
			if err != nil {
				return p, malformed
			}
			p.Root = root
			id, _ := base64.StdEncoding.DecodeString(l.ID)
			kid := sha256.Sum256(append([]byte(origin+"\n\x05"), id...))
			for _, line := range lines[4:] {
				raw, ok := strings.CutPrefix(line, "— "+origin+" ")
				if !ok {
					continue
				}
				sig, err := base64.StdEncoding.DecodeString(raw)
				if err != nil || len(sig) < 16 || string(sig[:4]) != string(kid[:4]) {
					continue
				}
				p.Timestamp = binary.BigEndian.Uint64(sig[4:])
				p.Signature = sig[12:]
				if l.checkHead(p) {
					return p, nil
				}
			}
		}
	}
	return p, errors.New("Could not verify the signed tree head with the bundled log key.")
}

type staticTiles struct {
	ctx  context.Context
	base string
}

func (staticTiles) Height() int                     { return 8 }
func (staticTiles) SaveTiles([]tlog.Tile, [][]byte) {}
func (s staticTiles) read(t tlog.Tile) ([]byte, error) {
	limit := int64(8192)
	if t.L < 0 {
		limit = 8 << 20
	}
	endpoint := s.base + strings.Replace(t.Path(), "tile/8/", "tile/", 1)
	b, err := logRead(s.ctx, endpoint, limit)
	// A partial tile may already have been replaced with a full one.
	if err != nil && t.W < 256 && strings.Contains(err.Error(), "HTTP 404") {
		report(s.ctx, "lookup.retry", "kind", callKind("GET", endpoint), "status", 404, "attempt", 1)
		t.W = 256
		return s.read(t)
	}
	return b, err
}
func (s staticTiles) ReadTiles(tiles []tlog.Tile) ([][]byte, error) {
	data := make([][]byte, len(tiles))
	for i, t := range tiles {
		b, err := s.read(t)
		if err != nil {
			return nil, err
		}
		if len(b) != 32*t.W && len(b) != 8192 {
			return nil, malformed
		}
		data[i] = b[:32*t.W]
	}
	return data, nil
}

func (l ctLog) resolve(ctx context.Context, want *tlog.Hash, idx int64) (evidence, entry, error) {
	p, err := l.head(ctx)
	var e entry
	if err != nil {
		return p, e, err
	}
	p.Index = idx
	var raw []byte
	if l.Monitor == "" {
		if want == nil {
			return p, e, malformed
		}
		var proof struct {
			Index *int64           `json:"leaf_index"`
			Path  tlog.RecordProof `json:"audit_path"`
		}
		endpoint := l.URL + "ct/v1/get-proof-by-hash?hash=" + url.QueryEscape(want.String()) + "&tree_size=" + strconv.FormatInt(p.Size, 10)
		data, err := logRead(ctx, endpoint, 65536)
		if err != nil {
			return p, e, err
		}
		if json.Unmarshal(data, &proof) != nil || proof.Index == nil || len(proof.Path) > 53 {
			return p, e, malformed
		}
		p.Index, p.Path = *proof.Index, proof.Path
		if p.Index < 0 || p.Index >= p.Size || tlog.CheckRecord(p.Path, p.Size, p.Root, p.Index, *want) != nil {
			return p, e, errors.New("Invalid inclusion proof.")
		}
		endpoint, _, _ = entryURL(l.URL+"ct/v1/get-sth", strconv.FormatInt(p.Index, 10))
		raw, err = logRead(ctx, endpoint, 8<<20)
		if err != nil {
			return p, e, err
		}
	} else {
		if idx < 0 || idx >= p.Size {
			return p, e, errors.New("Index outside the current checkpoint. Try again after the log merges the entry.")
		}
		s := staticTiles{ctx, l.Monitor}
		raw, err = s.read(tlog.Tile{H: 8, L: -1, N: idx / 256, W: int(min(int64(256), p.Size-idx/256*256))})
		if err != nil {
			return p, e, err
		}
		p.Path, err = tlog.ProveRecord(p.Size, idx, tlog.TileHashReader(tlog.Tree{N: p.Size, Hash: p.Root}, s))
		if err != nil {
			return p, e, err
		}
	}
	e, err = readEntry(raw, uint64(p.Index), l.Monitor != "")
	if err != nil {
		return p, e, err
	}
	p.Leaf = tlog.RecordHash(e.Leaf)
	if (want != nil && p.Leaf != *want) || tlog.CheckRecord(p.Path, p.Size, p.Root, p.Index, p.Leaf) != nil {
		return p, e, errors.New("The entry does not match the requested leaf and signed root.")
	}
	return p, e, nil
}
