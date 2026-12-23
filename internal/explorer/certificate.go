package explorer

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"fmt"
	"time"
)

// These fields belong to the selected certificate. In particular, do not
// substitute a log's supplementary precertificate for an uploaded leaf.
type certificateName struct {
	CommonName, DistinguishedName                   string
	Organization, Unit, Locality, Province, Country []string
}

func describeName(n pkix.Name) certificateName {
	return certificateName{
		CommonName: n.CommonName, DistinguishedName: n.String(), Organization: n.Organization,
		Unit: n.OrganizationalUnit, Locality: n.Locality, Province: n.Province, Country: n.Country,
	}
}

type certificateInfo struct {
	Subject, Issuer                    certificateName
	Serial, Fingerprint, PublicKeyHash string
	From, Until                        time.Time
	Signature, PublicKey               string
	DNS, IP, Email, URI                []string
	IsCA                               bool
	Root                               bool `json:",omitempty"`
	Version                            int
}

func otherNames(cert *x509.Certificate) []string {
	var out []string
	for _, ip := range cert.IPAddresses {
		out = append(out, "IP: "+ip.String())
	}
	for _, email := range cert.EmailAddresses {
		out = append(out, "Email: "+email)
	}
	for _, uri := range cert.URIs {
		out = append(out, "URI: "+uri.String())
	}
	return out
}

func isRootCA(cert *x509.Certificate) bool {
	return cert.IsCA && bytes.Equal(cert.RawSubject, cert.RawIssuer) && cert.CheckSignatureFrom(cert) == nil
}

func describePublicKey(cert *x509.Certificate) string {
	name := cert.PublicKeyAlgorithm.String()
	switch key := cert.PublicKey.(type) {
	case *ecdsa.PublicKey:
		name += " · " + key.Curve.Params().Name
	case *rsa.PublicKey:
		name += fmt.Sprintf(" · %d bits", key.N.BitLen())
	}
	return name
}

func describeCertificate(cert *x509.Certificate) certificateInfo {
	info := certificateInfo{
		Subject: describeName(cert.Subject), Issuer: describeName(cert.Issuer),
		Serial: cert.SerialNumber.Text(16), Fingerprint: fmt.Sprintf("%x", sha256.Sum256(cert.Raw)),
		PublicKeyHash: fmt.Sprintf("%x", sha256.Sum256(cert.RawSubjectPublicKeyInfo)),
		From:          cert.NotBefore.UTC(), Until: cert.NotAfter.UTC(),
		Signature: cert.SignatureAlgorithm.String(), PublicKey: describePublicKey(cert),
		DNS: cert.DNSNames, Email: cert.EmailAddresses, IsCA: cert.IsCA, Version: cert.Version,
	}
	for _, ip := range cert.IPAddresses {
		info.IP = append(info.IP, ip.String())
	}
	for _, uri := range cert.URIs {
		info.URI = append(info.URI, uri.String())
	}
	return info
}
