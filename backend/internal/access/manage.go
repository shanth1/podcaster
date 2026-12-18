package access

import (
	"crypto/rand"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/shanth1/podcaster/station/internal/httpapi"
)

var stale = errors.New("stale revision")

func failure(w http.ResponseWriter, err error) {
	switch err {
	case denied:
		httpapi.Error(w, 403, "passkey_failed")
	case stale:
		httpapi.Error(w, 409, "revision_conflict")
	default:
		httpapi.Error(w, 503, "access_storage")
	}
}

func (s *Store) Mount(mux *http.ServeMux, throttle func(http.ResponseWriter, *http.Request) bool) {
	mux.HandleFunc("GET /api/access", s.list)
	for route, fn := range map[string]http.HandlerFunc{"begin": s.begin, "finish": s.finish, "manage": s.manage} {
		mux.HandleFunc("POST /api/access/"+route, func(w http.ResponseWriter, r *http.Request) {
			// Never derive the relying party or the trusted origin from a request header.
			if r.Header.Get("Origin") != s.origin {
				httpapi.Error(w, 403, "invalid_origin")
				return
			}
			if route == "begin" && throttle(w, r) {
				return
			}
			fn(w, r)
		})
	}
}

type keyInfo struct {
	ID, Label string
	Last      time.Time
}
type grantInfo struct {
	ID, Name    string
	Until       time.Time
	InviteUntil *time.Time
}
type overview struct {
	Owner         bool
	Revision      uint64
	Current, Name string
	Keys          []keyInfo
	Grants        []grantInfo
	Sessions      []Session
}

func (s *Store) list(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	d := s.data
	a, p := d.lookup(s.token(r))
	if p == nil {
		s.mu.Unlock()
		httpapi.Error(w, 403, "host_required")
		return
	}
	v := overview{Owner: p.ID == d.Owner, Current: a.ID, Name: p.Name, Revision: d.Revision, Keys: []keyInfo{}, Grants: []grantInfo{}, Sessions: []Session{}}
	for _, session := range d.Sessions {
		if (v.Owner || session.Person == p.ID) && time.Now().Before(session.Until) && d.People[session.Person].active() {
			v.Sessions = append(v.Sessions, session)
		}
	}
	slices.SortFunc(v.Sessions, func(a, b Session) int { return b.Created.Compare(a.Created) })
	if v.Owner {
		for _, k := range p.Keys {
			v.Keys = append(v.Keys, keyInfo{k.ID, k.Label, k.Last})
		}
		for _, u := range d.People {
			if u.ID == d.Owner || !u.active() {
				continue
			}
			g := grantInfo{ID: u.ID, Name: u.Name, Until: u.Until}
			if u.InviteHash != "" {
				if !time.Now().Before(u.InviteUntil) {
					continue
				}
				g.InviteUntil = &u.InviteUntil
			}
			v.Grants = append(v.Grants, g)
		}
		slices.SortFunc(v.Grants, func(a, b grantInfo) int { return a.Until.Compare(b.Until) })
	}
	s.mu.Unlock()
	httpapi.JSON(w, 200, v)
}

type command struct {
	Action, ID, Name string
	Until            time.Time
	Revision         uint64
}

func (s *Store) manage(w http.ResponseWriter, r *http.Request) {
	var in command
	if !httpapi.Decode(w, r, &in) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	token := s.token(r)
	a, p := s.data.lookup(token)
	if p == nil {
		httpapi.Error(w, 403, "host_required")
		return
	}
	owner := p.ID == s.data.Owner
	if !owner && in.Action != "logout" && in.Action != "session" && in.Action != "others" {
		httpapi.Error(w, 403, "owner_required")
		return
	}
	var message, link string
	err := s.change(func(d *state) error {
		if in.Action != "logout" && d.Revision != in.Revision {
			return stale
		}
		switch in.Action {
		case "logout":
			delete(d.Sessions, token)
		case "session", "others":
			found := false
			for id, v := range d.Sessions {
				if !owner && v.Person != p.ID {
					continue
				}
				if in.Action == "session" && in.ID == v.ID || in.Action == "others" && p.ID == v.Person && v.ID != a.ID {
					delete(d.Sessions, id)
					found = true
				}
			}
			if !found {
				return stale
			}
			message = "Завершены сессии по запросу · " + p.Name
		case "remove-key":
			u := d.People[d.Owner]
			if len(u.Keys) <= 1 {
				return denied
			}
			n := len(u.Keys)
			u.Keys = slices.DeleteFunc(u.Keys, func(k Key) bool { return k.ID == in.ID })
			if n == len(u.Keys) {
				return stale
			}
			for id, v := range d.Sessions {
				if v.Key == in.ID {
					delete(d.Sessions, id)
				}
			}
			message = "Отозван ключ владельца"
		case "invite":
			name := strings.TrimSpace(in.Name)
			if name == "" || len(name) > 120 || strings.ContainsAny(name, "\r\n") || !in.Until.After(time.Now()) {
				return denied
			}
			secret := rand.Text() + rand.Text()
			u := &Person{ID: rand.Text(), Name: name, Until: in.Until, InviteHash: hash(secret), InviteUntil: time.Now().Add(30 * time.Minute)}
			d.People[u.ID] = u
			link = s.origin + "/studio#register=" + secret
			message = "Создано приглашение ведущего · " + name
		case "extend", "revoke":
			u := d.People[in.ID]
			if u == nil || u.ID == d.Owner {
				return stale
			}
			if in.Action == "extend" {
				if !in.Until.After(u.Until) {
					return denied
				}
				u.Until = in.Until
				message = "Продлён допуск · " + u.Name
			} else {
				delete(d.People, in.ID)
				for id, v := range d.Sessions {
					if v.Person == in.ID {
						delete(d.Sessions, id)
					}
				}
				message = "Отозван допуск · " + u.Name
			}
		default:
			return denied
		}
		return nil
	})
	if err != nil {
		failure(w, err)
		return
	}
	if message != "" {
		s.alert(message)
	}
	_, left := s.data.lookup(token)
	if left == nil {
		s.setCookie(w, s.cookie(), "", -1)
	}
	httpapi.JSON(w, 200, map[string]any{"link": link, "logout": left == nil})
}
