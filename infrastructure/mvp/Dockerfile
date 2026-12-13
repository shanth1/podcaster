FROM node:24.13.0-bookworm-slim AS client
WORKDIR /src/frontend
COPY frontend/ ./
COPY internal/station/web/feed.js /src/internal/station/web/feed.js
RUN corepack enable && yarn install --immutable && yarn workspace @app/station build

FROM golang:1.25.5-bookworm AS api
WORKDIR /src
COPY go.mod ./
COPY internal/ internal/
COPY media/ media/
COPY mvp/ mvp/
WORKDIR /src/mvp
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -o /out/station .

FROM scratch
COPY --from=api /out/station /station
COPY --from=client /src/frontend/apps/station/dist /web
USER 65532:65532
ENTRYPOINT ["/station","-addr",":8090","-web","/web"]
