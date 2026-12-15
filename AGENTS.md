# Repository guidelines

## Products

- Read [the product roadmap](ROADMAP.md) and [agent notes](docs/agents/products.md) for cross-product or Radio work. The [brainstorm](docs/ideas/radio-station.md) records options. Track engineering work in [TODO.md](TODO.md).
- Keep Radio independently buildable with `make radio`. Reuse small modules when behavior and trust boundaries match. Keep Studio privileges, renderer access and invitations out of Radio.

## Interface design

- Before designing or changing an interface, read the [Signaliki design code](design/DESIGN.md) and its linked product profile under [design/apps](design/apps). Apply agreed rules and keep prototype choices distinct from approved behavior. Preserve local conventions for undecided details.
- Use [shared styles and components](frontend/src/signaliki) for matching visual behavior. Keep the [offline examples](frontend/src/design-preview) out of production imports. For shared design changes, update the rules and examples together. Run `yarn design` in frontend and `python3 tests/browser/design.py` from the root. Review phone and desktop, RU/EN, both themes, keyboard and reduced motion.
- For design discovery, follow [the reference workflow](design/references/README.md). Inspect the directory directly, including ignored files and subdirectories. Discuss concrete examples with the owner before recording preferences. Save the synthesis in `design/analysis.md` and agreed rules in `design/DESIGN.md` so future sessions can use them without the original files.

## Layout

- `backend/` is a single Go module. Entry points are `cmd/server`, `cmd/renderer`, the offline test tool `cmd/simulator` and the local Radio demo `cmd/radio`. Keep the server buildable with CGO disabled.
- `frontend/` is the React and TypeScript app. Site manifests live under `sites/`. Keep controls bilingual (RU/EN) and usable on phones.
- `renderer-bevy/` is the optional Rust GPU compositor. CPU mode works without Cargo.
- `contracts/render.proto` defines the worker protocol. Run `make proto` after edits and include the generated Go bindings.
- `infrastructure/` contains Docker, Caddy and LiveKit configuration. `scripts/` owns local lifecycle and release management. Keep credentials, footage and machine state out of Git.
- See [the source map](docs/index.md), [development guide](docs/studio.md) and [agent workflow](docs/agents/README.md).

## Checks

Run `make check race` at the root. Use Go 1.25.5, Node 24, Yarn 4.12, a C compiler, libvpx, Opus and FFmpeg. Add Go tests in *_test.go and Rust tests in #[cfg(test)] modules. Use `cargo test --locked --release` from renderer-bevy for Rust changes. Use `yarn build` and `yarn lint` from frontend for UI work.

For the Radio demo, run `make radio` and `python3 tests/browser/radio.py` with Playwright Chromium. It uses a temporary loopback port.

For media changes use a fresh, idle test installation with a separate recordings directory. Run `make up RECORDINGS_DIR=tmp/test-recordings`, `make test-e2e` with Playwright Chromium, then `make down`. Browser tests control a real broadcast using synthetic inputs. Never run them against an active show.

Use gofmt, cargo fmt and frontend/.prettierrc. Use PascalCase components and camelCase event handlers. Keep short Conventional Commit subjects. Describe behavior, issues and checks in pull requests and include screenshots for visible UI changes.
