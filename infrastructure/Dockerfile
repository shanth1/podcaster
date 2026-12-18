FROM --platform=$BUILDPLATFORM node:24.13.0-bookworm-slim AS client
WORKDIR /src/frontend
COPY frontend/package.json frontend/yarn.lock frontend/.yarnrc.yml ./
RUN corepack enable && yarn install --immutable
COPY frontend/ ./
COPY backend/internal/station/web/feed.js /src/backend/internal/station/web/feed.js
ARG STATION_SITE=default
RUN yarn build

FROM --platform=$BUILDPLATFORM golang:1.25.5-bookworm AS modules
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download

FROM modules AS api
COPY backend/ ./
RUN mkdir -p /state/studio && chmod 700 /state/studio
ARG TARGETOS TARGETARCH
RUN --mount=type=cache,target=/root/.cache/go-build CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -mod=readonly -trimpath -o /out/station ./cmd/server

FROM golang:1.25.5-bookworm AS renderer-build
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
RUN apt-get update && apt-get install -y --no-install-recommends libvpx-dev libopus-dev
COPY backend/ ./
RUN --mount=type=cache,target=/root/.cache/go-build go build -mod=readonly -trimpath -o /out/render ./cmd/renderer

FROM debian:bookworm-slim AS renderer
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libvpx7 libopus0 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=renderer-build /out/render /render
USER 65532:65532
ENTRYPOINT ["/render"]

FROM scratch AS web
COPY --from=api --chown=65532:65532 /state/ /state/
COPY --from=api /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=api /out/station /station
COPY --from=client /src/frontend/dist /web
USER 65532:65532
ENTRYPOINT ["/station","-addr",":8090","-rpc",":18091","-web","/web"]
