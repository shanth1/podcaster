//go:build lite

package e2e_test

import "testing"

func TestLite(t *testing.T) { assertNoChat(t, setup(t)) }
