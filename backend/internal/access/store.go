// Package access manages the single station owner and time-limited presenters.
// One server process owns the state file and the private control socket.
package access

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/go-webauthn/webauthn/protocol"
	wa "github.com/go-webauthn/webauthn/webauthn"
)

type Key struct {
	ID         string
	Label      string
	Last       time.Time
	Credential wa.Credential
}
type Person struct {
	ID, Name    string
	Until       time.Time // zero for the owner
	Keys        []Key
	InviteHash  string
	InviteUntil time.Time
}

func (p *Person) WebAuthnID() []byte          { return []byte(p.ID) }
func (p *Person) WebAuthnName() string        { return p.Name + " · " + p.ID[:5] }
func (p *Person) WebAuthnDisplayName() string { return p.Name }
func (p *Person) WebAuthnCredentials() []wa.Credential {
	out := make([]wa.Credential, 0, len(p.Keys))
	for _, k := range p.Keys {
		out = append(out, k.Credential)
	}
	return out
}
func (p *Person) active() bool { return p != nil && (p.Until.IsZero() || time.Now().Before(p.Until)) }
func (p *Person) key(id []byte) *Key {
	for i, k := range p.Keys {
		if bytes.Equal(k.Credential.ID, id) {
			return &p.Keys[i]
		}
	}
	return nil
}

type Session struct {
	ID, Person, Key, Browser string
	Created, Until           time.Time
}
type state struct {
	Origin, Owner string
	People        map[string]*Person
	Sessions      map[string]Session // SHA256 of bearer token -> session with unrelated public ID
	Revision      uint64
}
type Store struct {
	mu        sync.Mutex
	file      string
	origin    string
	web       *wa.WebAuthn
	data      state
	flows     map[string]flow
	bootstrap string
	deadline  time.Time
	alert     func(string)
}

func Open(dir, origin string, alert func(string)) (*Store, error) {
	u, err := url.Parse(origin)
	if err != nil || u.Hostname() == "" || u.User != nil || origin != u.Scheme+"://"+u.Host || (u.Scheme != "https" && !(u.Scheme == "http" && u.Hostname() == "localhost")) {
		return nil, errors.New("set STUDIO_ORIGIN to an HTTPS origin or http://localhost[:port]")
	}
	web, err := wa.New(&wa.Config{RPID: u.Hostname(), RPDisplayName: "Signaliki", RPOrigins: []string{origin},
		AuthenticatorSelection: protocol.AuthenticatorSelection{UserVerification: protocol.VerificationRequired}})
	if err != nil {
		return nil, err
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	s := &Store{origin: origin, file: filepath.Join(dir, "access.json"), web: web, alert: alert, flows: map[string]flow{},
		data: state{Origin: origin, People: map[string]*Person{}, Sessions: map[string]Session{}}}
	b, err := os.ReadFile(s.file)
	if errors.Is(err, os.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return nil, err
	}
	var d state
	if json.Unmarshal(b, &d) != nil || d.Origin != origin || d.People[d.Owner] == nil || len(d.People[d.Owner].Keys) == 0 || d.Sessions == nil {
		return nil, errors.New("invalid access state or changed STUDIO_ORIGIN")
	}
	s.data = d
	return s, nil
}

func hash(v string) string { h := sha256.Sum256([]byte(v)); return hex.EncodeToString(h[:]) }
func (s *Store) cookie() string {
	if strings.HasPrefix(s.origin, "https:") {
		return "__Host-station_session"
	}
	return "station_session"
}
func (s *Store) token(r *http.Request) string {
	c, err := r.Cookie(s.cookie())
	if err != nil {
		return ""
	}
	return hash(c.Value)
}
func (d *state) lookup(token string) (Session, *Person) {
	a, ok := d.Sessions[token]
	if !ok || !time.Now().Before(a.Until) || !d.People[a.Person].active() {
		return Session{}, nil
	}
	return a, d.People[a.Person]
}

type Identity struct {
	ID, Session, Name string
	Owner             bool
}

func (s *Store) Identity(r *http.Request) Identity {
	s.mu.Lock()
	defer s.mu.Unlock()
	a, p := s.data.lookup(s.token(r))
	if p == nil {
		return Identity{}
	}
	return Identity{p.ID, a.ID, p.Name, p.ID == s.data.Owner}
}
func (s *Store) ValidSession(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for token, a := range s.data.Sessions {
		if a.ID == id {
			_, p := s.data.lookup(token)
			return p != nil
		}
	}
	return false
}

// Only commit to memory after a successful atomic replacement on disk.
func (s *Store) change(edit func(*state) error) error {
	var d state
	raw, err := json.Marshal(s.data)
	if err != nil {
		return err
	}
	if err = json.Unmarshal(raw, &d); err != nil {
		return err
	}
	for id, p := range d.People {
		if !p.active() || p.InviteHash != "" && !time.Now().Before(p.InviteUntil) {
			delete(d.People, id)
		}
	}
	for k := range d.Sessions {
		if _, p := d.lookup(k); p == nil {
			delete(d.Sessions, k)
		}
	}
	if err = edit(&d); err != nil {
		return err
	}
	d.Revision++
	raw, err = json.Marshal(d)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(s.file), ".access-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(raw); err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	if err = os.Rename(f.Name(), s.file); err != nil {
		return err
	}
	s.data = d
	return nil
}

// Issue is only called on the private socket. Recovery takes effect at redemption.
func (s *Store) Issue(recoverOwner bool) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if recoverOwner != (s.data.Owner != "") {
		return "", errors.New("owner state mismatch: use owner for setup, recover-owner for recovery")
	}
	token := rand.Text() + rand.Text()
	s.bootstrap = hash(token)
	s.deadline = time.Now().Add(5 * time.Minute)
	if recoverOwner {
		s.alert("Запрошено восстановление владельца через SSH")
	}
	return s.origin + "/studio#register=" + token, nil
}
