//go:build !lite

package e2e_test

import (
	"strings"
	"testing"

	"github.com/shanth1/podcaster/station/internal/station"
)

func TestChatIsolation(t *testing.T) {
	app := setup(t)
	path := "/api/rooms/a/messages"
	get(t, app, "/modules/chat", 200)
	post(t, app, path, `{"text":"  "}`, "", 400)
	post(t, app, path, `{"text":"Привет"}`, "", 201)
	post(t, app, path, `{"text":"Hello","role":"unknown"}`, "", 400)
	post(t, app, path, `{"text":"Welcome","role":"host"}`, "", 201)
	for _, role := range []string{"host", "viewer"} {
		if !strings.Contains(get(t, app, path, 200), `"role":"`+role+`"`) {
			t.Fatalf("missing chat role %q", role)
		}
	}
	if !strings.Contains(get(t, app, path, 200), "Привет") {
		t.Fatal("message lost")
	}
	if strings.TrimSpace(get(t, app, "/api/rooms/b/messages", 200)) != "[]" {
		t.Fatal("message leaked")
	}
	other, err := station.New(station.Config{Rooms: []string{"a"}, Disable: []string{"chat"}})
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	assertNoChat(t, other)
}
