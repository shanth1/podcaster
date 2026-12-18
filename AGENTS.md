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

## Studio call and access guardrails

- Treat [ADR-010](docs/decisions.md#adr-010-звонок-и-доступы) and the [target call model](docs/architecture/call.md) as approved but incomplete. The old single-guest, role-identity and `public/private/invite` flow is transitional. Keep the API, engineering backlog and acceptance matrix aligned with observed behavior. Leave unverified cases open.
- Support simultaneous guests. Never replace one guest with another or reuse role names as participant identities. Keep invitation, membership and viewer IDs distinct, and scope every authorization and reconnect check to the server-issued session.
- Redeem the guest code before any `getUserMedia` call. Invalid, expired or consumed codes must not trigger a device prompt. Device denial must not consume another invitation.
- Target viewer modes are only `open` and `code`. Do not add new `private`/`invite` modes. Version sharing snapshots and mutations; reject stale writes instead of using last-write-wins.
- Kick exactly one `membership_id`. It must not close the call, stop LIVE or recording, or disconnect other participants. Distinguish recoverable reconnect from terminal kick/revoke/call-close reasons; never reconnect a terminally revoked session.
- Derive chat role and author identity on the server. Never trust client-supplied `role`, `identity` or another participant's ID. Test permission ordering, concurrent guests, kick during LIVE, stale sharing writes, terminal reconnect and identity spoofing.

- Keep guest invite revocation, targeted removal, local leave, closing the call, stopping LIVE and stopping recording separate. Check fresh program segments, file growth and track cleanup, including permission requests that finish after cancellation.
- Let hooks own transport effects and shared state. Keep HTTP calls out of presentation components and LiveKit inside the media adapter. Use type-only imports for transport types. Run `yarn test` and `yarn lint` after changing those boundaries.
- Test access with keys enabled and separate browser contexts. Loopback Studio grants a host cookie on entry. Test stale controls, delayed replies, media progress across panel changes and reconnect after a signaling break.

## Checks

Run `make check race` at the root. Use Go 1.25.5, Node 24, Yarn 4.12, a C compiler, libvpx, Opus and FFmpeg. Add Go tests in *_test.go and Rust tests in #[cfg(test)] modules. Use `cargo test --locked --release` from renderer-bevy for Rust changes. Use `yarn build` and `yarn lint` from frontend for UI work.

For the Radio demo, run `make radio` and `python3 tests/browser/radio.py` with Playwright Chromium. It uses a temporary loopback port.

For media changes use a fresh, idle test installation with a separate recordings directory. Run `make up RECORDINGS_DIR=tmp/test-recordings`, `make test-e2e` with Playwright Chromium, then `make down`. Browser tests control a real broadcast using synthetic inputs. Never run them against an active show.

Use gofmt, cargo fmt and frontend/.prettierrc. Use PascalCase components and camelCase event handlers. Keep short Conventional Commit subjects. Describe behavior, issues and checks in pull requests and include screenshots for visible UI changes.
