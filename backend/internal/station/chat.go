//go:build !lite

package station

import "github.com/shanth1/podcaster/station/internal/chat"

func optionalModules() []module {
	return []module{{name: "chat", panel: "/modules/chat", mount: chat.Mount}}
}
