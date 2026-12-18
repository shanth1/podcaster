.DEFAULT_GOAL := help
GO_MODULE := github.com/shanth1/podcaster/station
BEVY_BIN := $(CURDIR)/renderer-bevy/target/release/station-bevy
.PHONY: help test-passkeys owner recover-owner notifications radio radio-run radio-server frontend-deps setup doctor up down restart status logs pair build server renderer frontend simulator test race check test-e2e proto bevy-build bevy-bench worker provision deploy activate rollback
help:
	@echo "make setup | doctor | up [NATIVE=1] [GPU=1] [LAN=1] [SITE=classroom] | up MOCK=1"
	@echo "make status | logs | restart | down"
	@echo "make radio | radio-run [RADIO_PORT=8091]"
	@echo "make build | check | test | race | test-e2e | proto | bevy-bench"
	@echo "make provision [GATEWAY=external] | deploy [VERSION=...] [FULL=1] | activate | rollback | worker [GPU=1]"
	@echo "make up PASSKEYS=1 | make owner | recover-owner | notifications [ENV=prod DEPLOY_HOST=user@host]"
owner recover-owner notifications:
	@python3 scripts/$(if $(filter prod,$(ENV)),deploy,station).py $@
setup doctor up down restart pair:
	@python3 scripts/station.py $@
status logs:
	@python3 scripts/$(if $(filter prod,$(ENV)),deploy,station).py $@
build: frontend server renderer
frontend-deps:
	cd frontend && yarn install --immutable
frontend: frontend-deps
	cd frontend && yarn build
RADIO_PORT ?= 8091
radio-server:
	cd backend && CGO_ENABLED=0 go build -mod=readonly -trimpath -o ../bin/radio ./cmd/radio
radio: frontend-deps radio-server
	cd frontend && yarn build:radio
radio-run: radio
	./bin/radio -port $(RADIO_PORT)
server:
	cd backend && CGO_ENABLED=0 go build -mod=readonly -trimpath -o ../bin/station-server ./cmd/server
renderer:
	cd backend && go build -mod=readonly -trimpath -o ../bin/station-render ./cmd/renderer
simulator:
	cd backend && CGO_ENABLED=0 go build -trimpath -o ../bin/station-simulator ./cmd/simulator
test: frontend-deps
	cd backend && go test ./... && go test -tags lite ./tests/e2e
	cd frontend && yarn test
	python3 -m unittest discover -s tests/scripts
race:
	cd backend && go test -race ./...
check: test build simulator radio
	@test -z "$$(gofmt -l backend)" || (gofmt -l backend && exit 1)
	cd backend && go vet ./...
	@cd backend && ! go list -tags lite -deps ./cmd/simulator | grep -q '/internal/chat$$'
	cd frontend && yarn lint
test-passkeys: frontend server
	python3 tests/browser/passkeys.py
test-e2e:
	@python3 scripts/station.py test-e2e
proto:
	cd backend && GOBIN="$(CURDIR)/tmp/tools" go install google.golang.org/protobuf/cmd/protoc-gen-go@v1.36.11
	cd backend && GOBIN="$(CURDIR)/tmp/tools" go install google.golang.org/grpc/cmd/protoc-gen-go-grpc@v1.5.1
	PATH="$(CURDIR)/tmp/tools:$$PATH" protoc --go_out=backend --go_opt=module=$(GO_MODULE) --go-grpc_out=backend --go-grpc_opt=module=$(GO_MODULE) contracts/render.proto
bevy-build:
	cd renderer-bevy && cargo build --locked --release
bevy-bench: bevy-build
	"$(BEVY_BIN)" --benchmark
	cd backend && BEVY_RENDERER="$(BEVY_BIN)" go test ./internal/render -run TestBevy -bench 'Benchmark(Compose|Bevy)' -benchtime=120x
WORKER_COMMAND = bin/station-render
ifdef DEPLOY_HOST
ifeq ($(WORKER_URL)$(WORKER_KEY),)
WORKER_COMMAND = python3 scripts/deploy.py worker
endif
endif
worker: renderer $(if $(filter 1,$(GPU)),bevy-build)
	BEVY_RENDERER="$(if $(filter 1,$(GPU)),$(BEVY_BIN))" $(WORKER_COMMAND)
provision deploy activate rollback:
	@python3 scripts/deploy.py $@
