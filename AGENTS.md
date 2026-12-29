# Working rules

## Commits

- Always commit your own completed changes before finishing a task; do not leave your work uncommitted.
- Commit only your own changes. Never stage or commit unrelated changes from the operator or other agents unless the operator explicitly asks you to include them.
- Stage exact paths you changed; check `git status` and `git diff --staged` before committing.
- Do not bypass hooks or gates with `--no-verify`; fix affected lint, typecheck, checks, tests, and docs review first.

## Forwarded reports

Forwarded QA, internal app and model reports are leads, not specs. Verify the observed behavior
against the product, tools, APIs and tests first.

- Fix contract violations and defects in the product: behavior, validation, tool output, errors, UI
  and tests.
- If a UX/contract gap can make an agent or user fail, fix it in the product (schema, validation,
  explicit error, guard, test), not only in docs.
- Prefer machine-enforced behavior: stable ids/enums, validation, explicit errors and tests. Docs
  and tool descriptions must match the implemented contract.
- Keep scope honest: separate genuine preferences or unrelated requests and propose them as
  explicit changes; do not silently change contract semantics.
- Report back: what changed, what was intentional and why, and what still needs a decision. Do not
  claim something is fixed when only documented.

## Local gates (`bun run gates`)

`bun run check` is an alias for `bun run gates`.

- `bun run gates` runs the same checks as CI: lint, per-workspace typecheck, custom checks
  (including docs freshness/build and build smoke) and grouped tests. Fresh passed gates are
  skipped by content fingerprint; failed gates always rerun. Do not pass `--force` routinely:
  when inputs are unchanged the gate is already fresh, and when inputs change it reruns by itself.
- Use `bun run gates --affected` while iterating; run plain `bun run gates` before pushing/releasing.
- Enable the local hooks once per clone with `bun run docs:site:hooks`: pre-commit checks
  structural docs/catalog/skills and runs `bun run gates --affected --plain --skip
  check:docs-site,check:build` (affected lint, typecheck, check, and test gates; the heavy build
  smoke runs in plain gates/CI; `bun run release` preflights full gates and sets
  `HARNESYS_RELEASE_COMMIT=1` so its mechanical version commit does not rerun them); commit-msg
  checks review of changed documented areas; do not add a pre-push gate hook (release creates
  the tag before pushing). When a behavior or script changes, update the owned docs under
  `apps/docs/content`; review checks only changed groups, and a deliberate no-doc change is
  acknowledged with `bun run docs:site:stamp --changed --ack <ids>` or a
  `Docs-Review: <id> — <reason>` commit trailer — never ack or stamp unreviewed groups.
- Fail-fast is the default: on the first failure it interrupts running gates, does not start
  waiting ones, and prints the failed gate output, log path and exact rerun command
  (`bun run gates --only <gate-id>`). After fixing, run that command.
- Use `--force` / `--no-cache` only for a full rerun, `--keep-going` only to collect all failures,
  and `--skip` only for a deliberate exclusion.
- Use `bun run gates list` to discover ids/groups and `bun run gates status` for
  fresh/stale/failed/never state. Selectors accept a gate id, group or glob.
- Gate state lives in `.cache/gates/state.json`; do not edit it by hand. Use
  `bun run gates reset` if it needs clearing.
- Interactive terminals show the live progress checklist; non-TTY, `CI` and `--plain` use line
  output.
