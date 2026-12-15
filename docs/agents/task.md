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

## Example after scene discovery exists

- **Q02** — add one scene under `backend/internal/scenes/new-scene/`. Include its manifest, assets, fixtures, tests and a short local README.
- **Contract** — consume the approved scene input and return a timestamped frame. Use the existing discovery mechanism.
- **Acceptance** — render two synthetic sources, remove one, confirm fallback, then verify an existing scene is unchanged. Build the station and inspect its scene list.
- **Boundary** — no edits outside the scene folder. If registration requires touching the host, capture the failure and open a separate integration task. Preserve the evidence that isolation is incomplete.
