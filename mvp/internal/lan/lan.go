package lan

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"errors"
	"fmt"
	"math/big"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"time"
)

// The CA signing key lives only during issuance. Only the leaf key goes to disk.
func issue(ip net.IP, dir string) error {
	now := time.Now()
	caKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	ca := &x509.Certificate{
		SerialNumber: big.NewInt(now.UnixNano()), Subject: pkix.Name{CommonName: "Podcaster LAN " + ip.String()},
		NotBefore: now.Add(-time.Hour), NotAfter: now.Add(180 * 24 * time.Hour),
		IsCA: true, BasicConstraintsValid: true, MaxPathLenZero: true, KeyUsage: x509.KeyUsageCertSign,
	}
	root, err := x509.CreateCertificate(rand.Reader, ca, ca, &caKey.PublicKey, caKey)
	if err != nil {
		return err
	}
	ca, err = x509.ParseCertificate(root)
	if err != nil {
		return err
	}
	leaf := &x509.Certificate{
		SerialNumber: big.NewInt(now.UnixNano() + 1), Subject: pkix.Name{CommonName: ip.String()},
		NotBefore: ca.NotBefore, NotAfter: ca.NotAfter, IPAddresses: []net.IP{ip},
		KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	cert, err := x509.CreateCertificate(rand.Reader, leaf, ca, &key.PublicKey, caKey)
	if err != nil {
		return err
	}
	priv, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return err
	}
	for _, f := range []struct {
		name, typ string
		data      []byte
	}{
		{"server.pem", "CERTIFICATE", cert}, {"server.key", "PRIVATE KEY", priv}, {"podcaster-ca.crt", "CERTIFICATE", root},
	} {
		if err := os.WriteFile(filepath.Join(dir, f.name), pem.EncodeToMemory(&pem.Block{Type: f.typ, Bytes: f.data}), 0600); err != nil {
			return err
		}
	}
	return nil
}

func Prepare(host, dir string) error {
	ip := net.ParseIP(host).To4()
	if !ip.IsPrivate() {
		return fmt.Errorf("LAN requires a private IPv4 address, got %q", host)
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	cert, err := tls.LoadX509KeyPair(filepath.Join(dir, "server.pem"), filepath.Join(dir, "server.key"))
	if errors.Is(err, os.ErrNotExist) {
		return issue(ip, dir)
	}
	if err != nil {
		return err
	}
	roots := x509.NewCertPool()
	data, err := os.ReadFile(filepath.Join(dir, "podcaster-ca.crt"))
	if err != nil {
		return err
	}
	roots.AppendCertsFromPEM(data)
	_, err = cert.Leaf.Verify(x509.VerifyOptions{Roots: roots, DNSName: host})
	if err != nil {
		return fmt.Errorf("LAN certificate invalid. Move %s aside, restart and trust the new certificate: %w", dir, err)
	}
	return nil
}

func Handler(app http.Handler) http.Handler {
	proxy := &httputil.ReverseProxy{Rewrite: func(req *httputil.ProxyRequest) {
		req.SetURL(&url.URL{Scheme: "http", Host: "127.0.0.1:18880"})
		req.Out.Header.Del("Cookie")
	}}
	mux := http.NewServeMux()
	mux.Handle("/rtc", proxy)
	mux.Handle("/rtc/", proxy)
	mux.Handle("/", app)
	return mux
}
