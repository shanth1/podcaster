# Repository Guidelines

## Project Structure

- `backend/main.go` serves the Go API on port 8080. It issues LiveKit tokens, tracks viewers, and publishes stream commands.
- `adapter/src/main.rs` consumes NATS commands, mixes LiveKit audio and video, and sends output to MediaMTX through FFmpeg.
- `frontend/apps/` contains three React and TypeScript workspaces. Each has application code in `src/`, imported assets in `src/assets/`, and static files in `public/`.
- `infrastructure/` holds Docker Compose and service configuration. Local recordings go under `infrastructure/recordings/`.

The backend and adapter exchange JSON on `adapter.commands` with actions `START` and `STOP`. The examples in `docs/events.md` are outdated. Keep both `AdapterContract` definitions in sync when changing the payload.

## Build and Run Locally

Install FFmpeg and make sure `ffmpeg` is on your PATH. Start the services in order, using separate terminals for long-running commands.

| Directory | Command | Purpose |
| --- | --- | --- |
| `infrastructure/` | `docker compose up -d` | Start LiveKit, MediaMTX, and NATS. |
| `backend/` | `go run .` | Start the API. |
| `adapter/` | `cargo run` | Build and run the media adapter. |
| `frontend/` | `yarn install` then `yarn dev` | Install dependencies and start all three Vite apps. |

From `frontend/`, run `yarn workspace @app/viewer build` to type-check and bundle the viewer. Run `yarn workspace @app/viewer lint` for ESLint. Substitute `@app/conference` or `@app/mixer` as needed.

## Coding Style

Use `gofmt` for Go and `cargo fmt` for Rust. Use tabs in Go and four spaces in Rust. Follow `frontend/.prettierrc` for TypeScript and JSX. Use two spaces, single quotes for strings, double quotes for JSX attributes, and semicolons. Name React components in PascalCase and event handlers in camelCase.

## Testing

No automated tests or coverage thresholds are configured. Add Go tests in `*_test.go` files and Rust unit tests in `#[cfg(test)]` modules. Run `go test ./...` from `backend/` and `cargo test` from `adapter/`.

For streaming changes, join `Studio1` in conference (3001), start the stream in mixer (3002), and check playback and viewer count in viewer (3003). Stop the stream and confirm playback ends.

## Commits and Pull Requests

Follow the short commit subjects in Git history, such as `fix: viewer count` or `feat(infra): added nats`. In pull requests, describe the behavior change, link relevant issues, list checks performed, and include screenshots for visible UI changes.
