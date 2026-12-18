package access

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/go-webauthn/webauthn/protocol"
	wa "github.com/go-webauthn/webauthn/webauthn"
	"github.com/shanth1/podcaster/station/internal/httpapi"
)

var denied = errors.New("access denied")

type flow struct {
	kind, person, invite, session, label string
	data                                 wa.SessionData
	until                                time.Time
	remember                             bool
}

func (s *Store) start(w http.ResponseWriter, f flow, opts any, data *wa.SessionData, err error) {
	if err != nil {
		httpapi.Error(w, 400, "passkey_failed")
		return
	}
	f.data = *data
	f.until = time.Now().Add(3 * time.Minute)
	nonce := rand.Text()
	s.flows[hash(nonce)] = f
	s.setCookie(w, s.cookie()+"_flow", nonce, 180)
	httpapi.JSON(w, 200, opts)
}
func (s *Store) setCookie(w http.ResponseWriter, name, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: name, Value: value, Path: "/", MaxAge: age, Secure: strings.HasPrefix(s.origin, "https:"), HttpOnly: true, SameSite: http.SameSiteStrictMode})
}
func (s *Store) register(w http.ResponseWriter, p *Person, f flow) {
	opts, data, err := s.web.BeginRegistration(p, wa.WithResidentKeyRequirement(protocol.ResidentKeyRequirementRequired), wa.WithExclusions(wa.Credentials(p.WebAuthnCredentials()).CredentialDescriptors()))
	s.start(w, f, opts, data, err)
}
func (s *Store) begin(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Kind, Invite, Label string
		Remember            bool
	}
	if !httpapi.Decode(w, r, &in) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for id, f := range s.flows {
		if !time.Now().Before(f.until) {
			delete(s.flows, id)
		}
	}
	if len(s.flows) >= 512 {
		httpapi.Error(w, 429, "slow_down")
		return
	}
	f := flow{kind: in.Kind, label: strings.TrimSpace(in.Label), remember: in.Remember}
	if len(f.label) > 120 {
		httpapi.Error(w, 400, "invalid_label")
		return
	}
	if f.label == "" {
		f.label = "Passkey"
	}
	switch in.Kind {
	case "login":
		opts, data, err := s.web.BeginDiscoverableLogin(wa.WithUserVerification(protocol.VerificationRequired))
		s.start(w, f, opts, data, err)
	case "add":
		a, p := s.data.lookup(s.token(r))
		if p == nil || p.ID != s.data.Owner {
			httpapi.Error(w, 403, "owner_required")
			return
		}
		f.session = a.ID
		opts, data, err := s.web.BeginLogin(p, wa.WithUserVerification(protocol.VerificationRequired))
		s.start(w, f, opts, data, err)
	case "preview", "register":
		f.invite = hash(in.Invite)
		if f.invite == s.bootstrap && time.Now().Before(s.deadline) {
			if in.Kind == "preview" {
				httpapi.JSON(w, 200, map[string]string{"role": "owner"})
				return
			}
			f.kind = "bootstrap"
			f.person = rand.Text()
			s.register(w, &Person{ID: f.person, Name: "Owner"}, f)
			return
		}
		for _, p := range s.data.People {
			if p.InviteHash == f.invite && p.active() && time.Now().Before(p.InviteUntil) {
				if in.Kind == "preview" {
					httpapi.JSON(w, 200, map[string]any{"role": "host", "name": p.Name, "until": p.Until})
					return
				}
				f.person = p.ID
				s.register(w, p, f)
				return
			}
		}
		httpapi.Error(w, 403, "invalid_invite")
	default:
		httpapi.Error(w, 400, "invalid_action")
	}
}

func browser(ua string) string {
	name := "Browser"
	for _, v := range []string{"Edg", "Firefox", "Chrome", "Safari"} {
		if strings.Contains(ua, v+"/") {
			name = v
			break
		}
	}
	for _, v := range []string{"iPhone", "iPad", "Android", "Macintosh", "Windows", "Linux"} {
		if strings.Contains(ua, v) {
			return name + " · " + v
		}
	}
	return name
}
func (s *Store) finish(w http.ResponseWriter, r *http.Request) {
	c, err := r.Cookie(s.cookie() + "_flow")
	if err != nil {
		httpapi.Error(w, 403, "passkey_failed")
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 128<<10))
	if err != nil || !json.Valid(raw) {
		httpapi.Error(w, 400, "invalid_json")
		return
	}
	r.Body = io.NopCloser(bytes.NewReader(raw))
	s.mu.Lock()
	defer s.mu.Unlock()
	f, ok := s.flows[hash(c.Value)]
	delete(s.flows, hash(c.Value))
	s.setCookie(w, s.cookie()+"_flow", "", -1)
	if !ok || !time.Now().Before(f.until) {
		httpapi.Error(w, 403, "passkey_failed")
		return
	}
	token := s.token(r)
	secret := rand.Text() + rand.Text()
	var a Session
	var message string
	err = s.change(func(d *state) error {
		current, actor := d.lookup(token)
		var p *Person
		var k *Key
		if f.kind == "login" || f.kind == "add" {
			var cred *wa.Credential
			var e error
			if f.kind == "add" {
				if actor == nil || actor.ID != d.Owner || current.ID != f.session {
					return denied
				}
				p = actor
				cred, e = s.web.FinishLogin(p, f.data, r)
			} else {
				_, cred, e = s.web.FinishPasskeyLogin(func(id, handle []byte) (wa.User, error) {
					p = d.People[string(handle)]
					if !p.active() || p.key(id) == nil {
						return nil, denied
					}
					return p, nil
				}, f.data, r)
			}
			if e != nil || cred == nil || !cred.Flags.UserVerified || cred.Authenticator.CloneWarning {
				return denied
			}
			k = p.key(cred.ID)
			if k == nil {
				return denied
			}
			k.Credential = *cred
			k.Last = time.Now()
			if f.kind == "add" {
				return nil
			}
			message = "Вход в Рубку"
		} else {
			switch f.kind {
			case "bootstrap":
				if s.bootstrap != f.invite || !time.Now().Before(s.deadline) {
					return denied
				}
				p = &Person{ID: f.person, Name: "Owner"}
				message = "Зарегистрирован ключ владельца"
				if d.Owner != "" {
					message = "Восстановлен владелец, прежние ключи и сессии владельца отозваны"
					delete(d.People, d.Owner)
					for id, v := range d.Sessions {
						if v.Person == d.Owner {
							delete(d.Sessions, id)
						}
					}
				}
				d.Owner = p.ID
				d.People[p.ID] = p
			case "register":
				p = d.People[f.person]
				if !p.active() || p.InviteHash != f.invite || !time.Now().Before(p.InviteUntil) {
					return denied
				}
				p.InviteHash = ""
				message = "Ведущий зарегистрировал ключ"
			case "extra":
				if actor == nil || actor.ID != d.Owner || current.ID != f.session {
					return denied
				}
				p = actor
				message = "Добавлен ключ владельца"
			default:
				return denied
			}
			cred, e := s.web.FinishRegistration(p, f.data, r)
			if e != nil || !cred.Flags.UserVerified {
				return denied
			}
			for _, u := range d.People {
				if u.key(cred.ID) != nil {
					return denied
				}
			}
			k = &Key{ID: rand.Text(), Label: f.label, Last: time.Now(), Credential: *cred}
			p.Keys = append(p.Keys, *k)
			if f.kind == "extra" {
				return nil
			}
		}
		now := time.Now()
		until := now.Add(12 * time.Hour)
		if f.kind == "register" || f.remember {
			until = now.Add(30 * 24 * time.Hour)
		}
		if !p.Until.IsZero() && p.Until.Before(until) {
			until = p.Until
		}
		if !now.Before(until) {
			return denied
		}
		a = Session{ID: rand.Text(), Person: p.ID, Key: k.ID, Browser: browser(r.UserAgent()), Created: now, Until: until}
		delete(d.Sessions, token)
		d.Sessions[hash(secret)] = a
		message += " · " + p.Name + " · " + a.Browser
		return nil
	})
	if err != nil {
		failure(w, err)
		return
	}
	if f.kind == "add" {
		f.kind = "extra"
		s.register(w, s.data.People[s.data.Owner], f)
		return
	}
	if f.kind == "bootstrap" {
		s.bootstrap = ""
	}
	if a.ID != "" {
		s.setCookie(w, s.cookie(), secret, max(1, int(time.Until(a.Until).Seconds())))
	}
	s.alert(message)
	w.WriteHeader(204)
}
