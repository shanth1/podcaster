ADDR ?= 127.0.0.1:8080
ROOMS ?= studio,relay
STARTUP ?= 900ms
FLAGS = -addr "$(ADDR)" -rooms "$(ROOMS)" -startup "$(STARTUP)"
COMPOSE = docker compose -f infrastructure/docker-compose.yml

MVP_PORT ?= 8090

.PHONY: help build local lite test race check dev dev-down mvp mvp-build mvp-down mvp-check mvp-browser mvp-proto lan lan-down lan-info bevy-build bevy-bench mvp-bevy lan-bevy
help:
	@echo "mvp-bevy / lan-bevy   Studio with experimental Bevy GPU composition"
	@echo "local     Go simulator, embedded UI and chat"
	@echo "lite      Go simulator without chat"
	@echo "mvp       Browser studio, LiveKit, guest and viewer at 127.0.0.1:8090"
	@echo "lan       HTTPS studio for devices on the same private network"
	@echo "lan-info  Show local LAN addresses and access key paths"
	@echo "lan-down  Stop the LAN studio and LiveKit"
	@echo "mvp-down  Stop the localhost studio and LiveKit"
	@echo "mvp-check Test the MVP backend and the station workspace"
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

mvp-build:
	@command -v ffmpeg >/dev/null || (echo "Install FFmpeg, libvpx and opus"; exit 1)
	cd frontend && yarn install --immutable && yarn workspace @app/station build
	cd mvp && CGO_ENABLED=0 go build -mod=readonly -trimpath -o ../bin/station-mvp .
	cd mvp && go build -mod=readonly -trimpath -o ../bin/station-render ./cmd/render

mvp: mvp-build
	MVP_PORT="$(MVP_PORT)" sh infrastructure/mvp/local.sh

mvp-down:
	sh infrastructure/mvp/local.sh down

mvp-check: check mvp-build
	@test -z "$$(gofmt -l mvp)" || (gofmt -l mvp; exit 1)
	cd mvp && go vet ./... && go test -race ./...
	cd frontend && yarn workspace @app/station lint

mvp-browser:
	MVP_URL="http://127.0.0.1:$(MVP_PORT)" python3 tests/browser/devices.py
	MVP_URL="http://127.0.0.1:$(MVP_PORT)" python3 tests/browser/mvp.py

mvp-proto:
	GOBIN="$(CURDIR)/tmp/tools" go install google.golang.org/protobuf/cmd/protoc-gen-go@v1.36.11
	GOBIN="$(CURDIR)/tmp/tools" go install google.golang.org/grpc/cmd/protoc-gen-go-grpc@v1.5.1
	PATH="$(CURDIR)/tmp/tools:$$PATH" protoc --go_out=paths=source_relative:. --go-grpc_out=paths=source_relative:. mvp/internal/wire/render.proto

lan: mvp-build
	sh infrastructure/mvp/lan.sh

lan-info:
	sh infrastructure/mvp/lan.sh info

lan-down:
	sh infrastructure/mvp/lan.sh down

BEVY_BIN := $(CURDIR)/renderer-bevy/target/release/station-bevy

bevy-build:
	cd renderer-bevy && cargo build --locked --release

bevy-bench: bevy-build
	"$(BEVY_BIN)" --benchmark
	cd mvp && BEVY_RENDERER="$(BEVY_BIN)" go test ./internal/render -run TestBevy -bench 'Benchmark(Compose|Bevy)' -benchtime=120x

mvp-bevy: mvp-build bevy-build
	BEVY_RENDERER="$(BEVY_BIN)" MVP_PORT="$(MVP_PORT)" sh infrastructure/mvp/local.sh

lan-bevy: mvp-build bevy-build
	BEVY_RENDERER="$(BEVY_BIN)" sh infrastructure/mvp/lan.sh
