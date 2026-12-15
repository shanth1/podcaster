package auth

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestOfferAndCookie(t *testing.T) {
	i, err := Issue()
	if err != nil || len(i.Pin) != 8 || !i.Accept(i.Pin) || !i.Accept(i.Code) || i.Accept("") {
		t.Fatal("offer invalid")
	}
	i.Expires = time.Now().Add(-time.Second)
	if i.Accept(i.Pin) || i.Accept(i.Code) {
		t.Fatal("expired offer")
	}
	value := Session("secret", "host", time.Now().Add(time.Hour))
	if !Valid("secret", "host", value) || Valid("secret", "viewer", value) || Valid("changed", "host", value) || Valid("secret", "host", value+"a") || Valid("secret", "host", Session("secret", "host", time.Now().Add(-time.Hour))) {
		t.Fatal("invalid session validation")
	}
}
func TestPairOnce(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "pair.json"), []byte(`{"Pin":"01234567","Until":4102444800}`), 0600); err != nil {
		t.Fatal(err)
	}
	if Pair(dir, "12345678") || !Pair(dir, "01234567") || Pair(dir, "01234567") {
		t.Fatal("pair code reuse")
	}
}
