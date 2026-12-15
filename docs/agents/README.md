# Agent workflow

For interface work, read [the design code](../../design/DESIGN.md). When reviewing references, follow the [discovery workflow](../../design/references/README.md) and check local files even if Git ignores them.

For product scope, start with the [human roadmap](../../ROADMAP.md) and [product boundaries and Radio task brief](products.md). Treat the [brainstorm](../ideas/radio-station.md) as research and proposals.

Read [AGENTS.md](../../AGENTS.md), the [engineering backlog](../../TODO.md), [source map](../index.md) and relevant [contracts](../events.md). Use the [task brief](task.md) to define evidence before modifying behavior. Check Git status and preserve local changes, certificates, recordings and settings.

Use [the simulator](../local.md) for lifecycle tests and [the real station](../studio.md) for browser playback. Keep LiveKit tracks private. Protobuf changes require regenerating bindings with make proto. Check the [module boundaries](../architecture/modules.md) and keep GPU support optional. Run browser tests on an isolated instance with synthetic inputs. Validate the default site and classroom when modifying site composition. Use [LAN](../lan.md) for multiple devices. See [deployment](../deploy.md) for remote operation.

Document user-facing changes in Russian and code comments in English. Update links and paths in the same change. Report observed behavior, tests, failures and remaining verification. Include new files in the review. Never print or commit secrets, credentials or guest footage.
