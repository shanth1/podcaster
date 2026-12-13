# Task brief

Copy only the fields relevant to the task. Use a [roadmap ID](../../TODO.md) and link to the owning contract. Existing source paths come from the [index](../index.md). Check proposed paths against the current tree.

```text
ID and outcome
Observed baseline and reproduction
Allowed paths, including local tests and documentation
Out of scope
Contract and approved decisions
Dependencies and fixtures
Acceptance cases, including one failure case
Commands and evidence to collect
Documentation to update
```

## Example for the current prototype

- **M01** — quantify jitter with two video tracks before changing the pipeline.
- **Scope** — local measurements and an experiment report under `docs/experiments/`. If per-stage counters are missing, request a separate instrumentation task under `adapter/`.
- **Baseline** — follow the [media protocol](../architecture/media.md). Record tool versions, build mode, duration, input rate and output rate.
- **Evidence** — compare a stable run and an observed stall. Mark missing values as unavailable. If no real source is available, report that limitation and leave the real-media criterion open.
- **Exclusions** — no new renderer, no dependency upgrades, no production deployment.

## Example after scene discovery exists

- **Q02** — add one scene under `media/scenes/new-scene/`. Include its manifest, assets, fixtures, tests and a short local README.
- **Contract** — consume the approved scene input and return a timestamped frame. Use the existing discovery mechanism.
- **Acceptance** — render two synthetic sources, remove one, confirm fallback, then verify an existing scene is unchanged. Build the station and inspect its scene list.
- **Boundary** — no edits outside the scene folder. If registration requires touching the host, capture the failure and open a separate integration task. Preserve the evidence that isolation is incomplete.
