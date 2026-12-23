// Package egress restricts outbound connections to public addresses.
package egress

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/netip"
	"syscall"
	"time"
)

var ErrDestination = errors.New("CT destination blocked")

// NewTransport checks resolved addresses before connecting on port 443.
func NewTransport() http.RoundTripper {
	// Check the actual numeric destination of every socket after resolution.
	// Dialer retains IPv4/IPv6 fallback and TLS still authenticates the URL host.
	d := net.Dialer{Timeout: 6 * time.Second, ControlContext: func(_ context.Context, _ string, address string, _ syscall.RawConn) error {
		addr, err := netip.ParseAddrPort(address)
		if err != nil || addr.Port() != 443 || !PublicAddress(addr.Addr()) {
			return ErrDestination
		}
		return nil
	}}
	transport := &http.Transport{
		Proxy: nil, DialContext: d.DialContext, ForceAttemptHTTP2: true,
		TLSHandshakeTimeout: 6 * time.Second, IdleConnTimeout: 60 * time.Second,
		MaxConnsPerHost: 4, MaxResponseHeaderBytes: 64 << 10,
	}
	return transport
}

var reservedCTNetworks = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("100.64.0.0/10"),
	netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("192.88.99.0/24"), netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"), netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("240.0.0.0/4"), netip.MustParsePrefix("2001::/23"),
	netip.MustParsePrefix("2001:db8::/32"), netip.MustParsePrefix("2002::/16"),
	netip.MustParsePrefix("3fff::/20"),
}

func PublicAddress(a netip.Addr) bool {
	a = a.Unmap()
	if !a.IsGlobalUnicast() || a.IsPrivate() || a.Zone() != "" {
		return false
	}
	if a.Is6() && !netip.MustParsePrefix("2000::/3").Contains(a) {
		return false
	}
	for _, p := range reservedCTNetworks {
		if p.Contains(a) {
			return false
		}
	}
	return true
}
