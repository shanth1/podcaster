package room

import (
	"fmt"
	"regexp"
)

var valid = regexp.MustCompile("^[a-z][a-z0-9-]{0,31}$")

type Catalog struct{ ids []string }

func New(ids []string) (Catalog, error) {
	if len(ids) == 0 {
		return Catalog{}, fmt.Errorf("at least one room is required")
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if !valid.MatchString(id) || seen[id] {
			return Catalog{}, fmt.Errorf("invalid or duplicate room %q", id)
		}
		seen[id] = true
	}
	return Catalog{ids: append([]string(nil), ids...)}, nil
}

func (c Catalog) IDs() []string { return append([]string(nil), c.ids...) }
