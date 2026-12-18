# Task brief

Copy only the fields relevant to the task. Use a [roadmap ID](../../TODO.md) and link to the owning contract. Existing source paths come from the [index](../index.md). Check proposed paths against the current tree.

```text
ID and outcome
Observed baseline and reproduction
Allowed paths, including local tests and documentation
Out of scope
Contract and approved decisions
Observed transitional behavior vs target behavior
Dependencies and fixtures
Acceptance cases, including one failure case
Commands and evidence to collect
Documentation to update
```

## Studio call and access tasks

Read [ADR-010](../decisions.md#adr-010-звонок-и-доступы), the [target call model](../architecture/call.md) and the [current API](../events.md) together. The current implementation is transitional. Put target-only fields and routes in the target document, not in the list of working API operations. Do not close a task using evidence from the old single-guest flow.

Include the relevant negative cases in the brief and evidence: no `getUserMedia` for an invalid code, no replacement of an existing guest, no LIVE stop after a targeted kick, no stale sharing overwrite, no reconnect after a terminal reason, and no chat impersonation through client-supplied identity fields. Record untested rows as pending in the [acceptance matrix](../acceptance.md#матрица-целевого-звонка-и-доступов).

Record who owns the session, lease, local tracks, revisions and subscriptions. List what survives leaving a tab, network loss, a panel switch, a rejected command and revocation. Include a protected LAN test with distinct browser contexts. Check a fresh HLS segment and a growing recording in the same run after removal. Keep synthetic and physical-device evidence separate.

## Example after scene discovery exists

- **Q02** — add one scene under `backend/internal/scenes/new-scene/`. Include its manifest, assets, fixtures, tests and a short local README.
- **Contract** — consume the approved scene input and return a timestamped frame. Use the existing discovery mechanism.
- **Acceptance** — render two synthetic sources, remove one, confirm fallback, then verify an existing scene is unchanged. Build the station and inspect its scene list.
- **Boundary** — no edits outside the scene folder. If registration requires touching the host, capture the failure and open a separate integration task. Preserve the evidence that isolation is incomplete.
