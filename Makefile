ADDR ?= 127.0.0.1:8080
ROOMS ?= studio,relay
STARTUP ?= 900ms
FLAGS = -addr "$(ADDR)" -rooms "$(ROOMS)" -startup "$(STARTUP)"
COMPOSE = docker compose -f infrastructure/docker-compose.yml

.PHONY: help build local lite test race check dev dev-down
help:
	@echo "local     Go simulator, embedded UI and chat"
	@echo "lite      Go simulator without chat"
	@echo "build     Build both standalone binaries"
	@echo "test      Offline unit, boundary and HTTP tests"
	@echo "race      Run concurrent tests with the race detector"
	@echo "check     Format check, vet, test and verify lite dependencies"
	@echo "dev       Start the original LiveKit / Rust / Vite development stack"
	@echo "dev-down  Stop the Compose services"

build:
	CGO_ENABLED=0 go build -trimpath -o bin/station ./cmd/station
	CGO_ENABLED=0 go build -trimpath -tags lite -o bin/station-lite ./cmd/station

local:
	CGO_ENABLED=0 go run ./cmd/station $(FLAGS)

lite:
	CGO_ENABLED=0 go run -tags lite ./cmd/station $(FLAGS)

test:
	go test ./...
	go test -tags lite ./tests/e2e

race:
	go test -race ./...

check: test
	@test -z "$$(gofmt -l cmd internal media tests)" || (gofmt -l cmd internal media tests && exit 1)
	go vet ./...
	go list -tags lite -deps ./cmd/station > /dev/null
	@if go list -tags lite -deps ./cmd/station | grep -q '/internal/chat$$'; then echo 'chat linked in lite'; exit 1; fi

dev:
	@command -v ffmpeg >/dev/null || (echo "Install FFmpeg to run dev"; exit 1)
	$(COMPOSE) config --quiet
	cd frontend && yarn install --immutable
	cd backend && go build -mod=readonly -o ../bin/legacy-api .
	cargo build --manifest-path adapter/Cargo.toml --release --locked
	$(COMPOSE) up -d --wait
	curl -fsS --retry 10 --retry-delay 1 --retry-connrefused --max-time 2 http://localhost:8222/healthz > /dev/null
	cd frontend && yarn concurrently --kill-others --names api,media,web "../bin/legacy-api" "../adapter/target/release/podcaster-adapter" "yarn dev"

dev-down:
	$(COMPOSE) down
