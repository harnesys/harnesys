Five declarative event-subscription trigger kinds on the platform bus. Matching is done by the host event engine (the `source` block on each descriptor); the add-on itself carries no runtime code: the trigger `start`/`stop` pairs are no-ops so instance lifecycle calls never fail. Global kinds are `harnesys.events.<kind>` (agents pass the bare `kind` with `addonId: "harnesys.events"`).

- **run** — bus pattern `run.*`; filters: event names, agent, thread. Identity dedup on `runId`.
- **issue** — `issue.*`; filters: single issue, board, label, status, stage list. Terminal: `issue.deleted` fires once, then the instance auto-disables unless `autoDisable` is off. Identity dedup on `issueId + change + issue.updatedAt`.
- **approval** — `approval.*`; filters: event names, agent, thread. Identity dedup on `approvalId + status`.
- **source** — `source.*`; occurrence dedup (every watcher emission is distinct, coalescing is the debouncer's job), headless FS watching while any instance is enabled, glob path filter, change-kind filter.
- **custom** — freeform bus pattern per instance (`pattern` field) plus an optional `filters` JSON object of `{"dot.path": value | [values]}`. Invalid filters JSON disables matching for the instance; the server log carries the reason. Add-ons that publish their own events ship their own subscription kinds in their own manifests; nothing here references another add-on's namespace.

Every kind also works with notification targets: a fire can deliver to an `inbox`/`telegram`/`email`/`webhook` channel instead of waking a thread.
