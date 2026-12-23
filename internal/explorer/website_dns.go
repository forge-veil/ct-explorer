package explorer

import (
	"ct-explorer/internal/egress"

	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
)

const familyURL = "https://family.cloudflare-dns.com/dns-query"

var errSitePolicy = errors.New("website blocked")
var errSiteDNS = errors.New("website DNS check unavailable")

func newFamilyClient() *http.Client {
	return &http.Client{
		Transport:     egress.NewTransport(),
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}

// Only use addresses returned by the filtered resolver. Both families must
// complete successfully, even if one has no records. Never retry via system DNS.
func familyAddresses(ctx context.Context, client *http.Client, host string) ([]netip.Addr, error) {
	var ips []netip.Addr
	for _, q := range []struct {
		kind string
		code int
	}{{"A", 1}, {"AAAA", 28}} {
		endpoint := familyURL + "?name=" + url.QueryEscape(host) + "&type=" + q.kind
		finish := beginCall(ctx, "GET", endpoint)
		answers, err := familyQuery(ctx, client, endpoint, host, q.code)
		if err != nil {
			if errors.Is(err, errSitePolicy) {
				finish("Blocked")
			} else {
				finish("Failed")
			}
			return nil, err
		}
		finish("200")
		ips = append(ips, answers...)
	}
	if len(ips) == 0 {
		return nil, egress.ErrDestination
	}
	return ips, nil
}

func familyQuery(ctx context.Context, client *http.Client, endpoint, host string, kind int) ([]netip.Addr, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, errSiteDNS
	}
	req.Header.Set("Accept", "application/dns-json")
	res, err := client.Do(req)
	if err != nil {
		return nil, errSiteDNS
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, errSiteDNS
	}
	var msg struct {
		Status   *int
		TC       bool
		Question []struct {
			Name string
			Type int
		}
		Answer []struct {
			Type int
			Data string
		}
	}
	const limit = 256 << 10
	body, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || len(body) > limit || json.Unmarshal(body, &msg) != nil || msg.Status == nil || msg.TC ||
		len(msg.Question) != 1 || msg.Question[0].Type != kind ||
		!strings.EqualFold(strings.TrimSuffix(msg.Question[0].Name, "."), host) {
		return nil, errSiteDNS
	}
	if *msg.Status == 3 {
		return nil, egress.ErrDestination
	}
	if *msg.Status != 0 {
		return nil, errSiteDNS
	}
	var ips []netip.Addr
	for _, answer := range msg.Answer {
		if answer.Type == 5 {
			continue
		} // CNAME is never resolved separately.
		if answer.Type != kind {
			return nil, errSiteDNS
		}
		ip, err := netip.ParseAddr(answer.Data)
		if err != nil || ip.Is4() != (kind == 1) {
			return nil, errSiteDNS
		}
		if !egress.PublicAddress(ip) {
			return nil, errSitePolicy
		}
		ips = append(ips, ip)
	}
	return ips, nil
}
