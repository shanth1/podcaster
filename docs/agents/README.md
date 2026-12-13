# Agent workflow for Codex and OpenCode

Use [local mode](../local.md) for offline work. Run `make local`, `make lite`, `make check race build` from the root. The root Go module owns broadcast state, chat and the simulator. Keep it free of network dependencies.

For [real media](../mvp.md), use `mvp/`, `frontend/apps/station/` and `infrastructure/mvp/`. Read [acceptance evidence](../acceptance.md). Run `make mvp-check`. The renderer lives in `mvp/cmd/render`. Run `make mvp-proto` after changing the gRPC contract. Keep private LiveKit tracks separate from HLS. Scene layouts live in `mvp/internal/scenes/<id>/scene.json`, site profiles in `frontend/apps/station/sites/<id>/site.json`. Run `make mvp-browser` only against a fresh `make mvp` instance. It starts and stops broadcasts with synthetic devices. See [deployment](../deploy.md) for the Linux profile. The nested `backend/` Go module, Rust adapter and three original Vite apps remain a separate prototype behind `make dev`. Check the profile before editing an API contract.

Use [LAN mode](../lan.md) for cross-device testing. Keep generated keys and certificates under ignored `tmp/lan/`. Treat the optional [Bevy compositor](../bevy.md) in `renderer-bevy/` independently of the old `adapter/`. Run `make bevy-bench` on a GPU to check Rust and Go frame exchange and recovery. The default MVP must still build without Cargo.

Start with the root `AGENTS.md` when present. This page adds the owner's product constraints and a task-specific reading path. The [current contract](../events.md) supersedes the historical `adapter.command` examples. Treat the [roadmap](../../TODO.md) as work to do. Proposed packages and commands do not exist until verified in the tree.

For a fresh session, use `Read docs/agents/README.md and TODO.md. Work on M01 only. Check its prerequisites before editing. Report the evidence for each acceptance case.` Replace M01 with the selected task ID.

## Pick the smallest useful context

| Task | Read first | Inspect next |
| --- | --- | --- |
| Locate code | [Source map](../index.md) | Relevant entry point and its manifest |
| Run or reproduce | [Development](../development.md) | [Known issues](../audit.md) |
| Change API or worker | [Current messages](../events.md) | [Lifecycle proposal](../architecture/broadcast.md) |
| Change rendering or sound | [Media experiment](../architecture/media.md) | [Rust entry point](../../adapter/src/main.rs) |
| Add a module or site | [Module boundaries](../architecture/modules.md) | [Decisions](../decisions.md) |
| Change scope or deployment | [Product](../product.md) | [Operations](../operations.md) or [Telegram](../telegram.md) |

## Working agreement

1. Read the requested task and related decisions. Check `git status --short` and preserve unrelated work. Identify the smallest set of files that own the behavior. Verify the current code before relying on a document.
2. Use the [task brief](task.md) for scoped changes. Record the baseline, including existing failures. For bugs, add a failing test or a repeatable observation before the fix.
3. Work autonomously on local implementation details. Ask the owner before committing to major changes in module boundaries, persistent state, public protocols, rendering technology, deployment model or product scope. Record alternatives, trade-offs and evidence in [decisions](../decisions.md). A proposed ADR is not approval.
4. Prefer one complete behavior per change. Keep tests, module docs and generated bindings with their owner. A new shared API, dependency or root registration change needs an explicit scope adjustment for a task restricted to one folder.
5. Check touched modules and their contracts. Verify actual behavior on the real media path for playback claims. Report simulations and untested cases separately. Update relevant documentation with each change.

## Style and testing

- Write human-facing documentation in Russian. Use English for agent instructions, code, concise comments, test names and Conventional Commits. Explain only non-obvious invariants. Keep UI text ready for Russian and English.
- Go is required for the backend. Prefer consumer-defined interfaces and small packages. Use `gofmt` and table-driven `TestXxx` cases in `*_test.go`. Generate mocks from owned ports when useful. Use controllable clocks for retries and deadlines.
- For Rust use `cargo fmt`, `cargo test --locked` and targeted tests for track lifetime, cancellation and bounded buffers. Compare media benchmarks in release mode.
- For TypeScript use strict types, public module exports, Prettier and per-workspace ESLint. Keep the existing two-space indent. Introduce FSD layers as needed. Exercise touch and keyboard interaction for changed controls.
- The [E2E package](../../tests/e2e/local_test.go) drives the public local HTTP API in-process. Separate offline scenarios from tests using real services. There is no coverage threshold.
- Keep fixtures synthetic. Exclude tokens, guest footage, recordings, local settings and generated build output from commits. Never copy live tokens into examples or logs.

## Completion

Compare `git diff --name-only`, `git diff --cached --name-only` and `git ls-files --others --exclude-standard` with the starting inventory. Include new files when checking boundaries. Run `git diff --check`. Report behavior, paths, tests, failures, remaining risks and any decision needed. For UI changes attach evidence when available. Use subjects such as `fix(viewer): keep playback during status retries`.

A coordinator can maintain the root roadmap and file index in a separate documentation change when strict module isolation is being demonstrated. Keep the implementation diff independently reviewable.
