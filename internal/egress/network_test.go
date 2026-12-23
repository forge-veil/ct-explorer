package egress

import (
	"net/netip"
	"testing"
)

func TestCTSocketAddresses(t *testing.T) {
	for _, s := range []string{"127.0.0.1", "::1", "::ffff:127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.0.1", "169.254.169.254", "fd00::1", "100.64.0.1", "64:ff9b::a00:1", "0.0.0.1", "192.0.2.1", "2001:db8::1", "fe80::1", "224.0.0.1"} {
		if PublicAddress(netip.MustParseAddr(s)) {
			t.Fatal(s)
		}
	}
	for _, s := range []string{"1.1.1.1", "2606:4700:4700::1111"} {
		if !PublicAddress(netip.MustParseAddr(s)) {
			t.Fatal(s)
		}
	}
}
