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
