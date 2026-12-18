package main

import (
	"context"
	"errors"
	"testing"
)

func TestFailureCode(t *testing.T) {
	tests := []struct {
		err  error
		want string
	}{
		{errors.New("host media missing"), "host_media_missing"},
		{errors.New("join studio: unavailable"), "livekit_failed"},
		{errors.New("gpu_failed"), "gpu_failed"},
		{errors.New("input_lost"), "input_lost"},
		{errors.New("encoder overload"), "encoder_failed"},
		{context.Canceled, "renderer_disconnected"},
		{errors.New("disk detail"), "worker_failed"},
		{nil, "worker_failed"},
	}
	for _, test := range tests {
		if got := failureCode(test.err); got != test.want {
			t.Errorf("failureCode(%v) = %q, want %q", test.err, got, test.want)
		}
	}
}
