package lan

import (
	"bytes"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"os"
	"path/filepath"
	"testing"
)

func TestLANCertificate(t *testing.T) {
	dir := t.TempDir()
	for _, bad := range []string{"0.0.0.0", "127.0.0.1", "example.org", "192.0.2.1"} {
		if Prepare(bad, dir) == nil {
			t.Fatal("accepted", bad)
		}
	}
	ip := "192.168.1.5"
	if err := Prepare(ip, dir); err != nil {
		t.Fatal(err)
	}
	root := func() []byte {
		data, e := os.ReadFile(filepath.Join(dir, "podcaster-ca.crt"))
		if e != nil {
			t.Fatal(e)
		}
		return data
	}
	first := root()
	block, _ := pem.Decode(first)
	ca, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		t.Fatal(err)
	}
	pair, err := tls.LoadX509KeyPair(filepath.Join(dir, "server.pem"), filepath.Join(dir, "server.key"))
	if err != nil {
		t.Fatal(err)
	}
	if len(ca.SubjectKeyId) == 0 || !bytes.Equal(pair.Leaf.AuthorityKeyId, ca.SubjectKeyId) {
		t.Fatal("missing authority key identifier")
	}
	if err := Prepare(ip, dir); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(first, root()) || bytes.Contains(first, []byte("PRIVATE")) {
		t.Fatal("wrong CA")
	}
	if Prepare("192.168.1.7", dir) == nil {
		t.Fatal("accepted wrong IP")
	}
}
