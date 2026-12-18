// Package auth manages temporary invitations and signed browser sessions.
package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math/big"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type Invitation struct {
	ID      string    `json:"id"`
	Code    string    `json:"code"`
	Pin     string    `json:"pin"`
	Expires time.Time `json:"expires"`
}

func Issue() (Invitation, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(100000000))
	if err != nil {
		return Invitation{}, err
	}
	return Invitation{ID: rand.Text(), Code: rand.Text(), Pin: fmt.Sprintf("%08d", n), Expires: time.Now().Add(10 * time.Minute)}, nil
}

func (i Invitation) Accept(value string) bool {
	return time.Now().Before(i.Expires) && (Equal(i.Code, value) || Equal(i.Pin, value))
}
func Equal(a, b string) bool { return a != "" && hmac.Equal([]byte(a), []byte(b)) }

// Session cookies survive restarts. Rotating the relevant key invalidates them.
func Session(key, role string, expires time.Time) string {
	stamp := strconv.FormatInt(expires.Unix(), 10)
	mac := hmac.New(sha256.New, []byte(key))
	mac.Write([]byte(role + "." + stamp))
	return stamp + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}
func Valid(key, role, value string) bool {
	stamp, _, ok := strings.Cut(value, ".")
	n, err := strconv.ParseInt(stamp, 10, 64)
	expires := time.Unix(n, 0)
	return key != "" && ok && err == nil && time.Now().Before(expires) && Equal(Session(key, role, expires), value)
}

// Bind an opaque browser credential to a public ID. IDs alone never grant access.
func Bind(key, scope, id string) string {
	return id + "." + Session(key, scope+":"+id, time.Now().Add(7*24*time.Hour))
}

func BoundID(key, scope, value string) string {
	id, sig, ok := strings.Cut(value, ".")
	if !ok || id == "" || !Valid(key, scope+":"+id, sig) {
		return ""
	}
	return id
}

// Pair consumes a locally issued, short-lived owner code. Call under the login lock.
func Pair(dir, value string) bool {
	if dir == "" || len(value) != 8 {
		return false
	}
	file := filepath.Join(dir, "pair.json")
	data, err := os.ReadFile(file)
	var p struct {
		Pin   string
		Until int64
	}
	return err == nil && json.Unmarshal(data, &p) == nil && time.Now().Unix() < p.Until && Equal(p.Pin, value) && os.Remove(file) == nil
}
