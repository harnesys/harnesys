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
- **Agents: use scoped gates only while working.** Do not run plain `bun run gates`, `--force`,
  `--no-cache`, `check:build` or `test:e2e` on every edit/step; the operator runs the full gate
  suite before pushing/releasing and CI runs it on every change. Other agents share the machine:
  unnecessary parallel heavy runs are a stop-the-world failure, and a full rerun after one
  failure wastes everyone's time.
  - `bun run gates --affected` — gates in the impact radius of uncommitted changes (heavy
    `check:build`/e2e gates are skipped unless `--include-heavy` or explicit `--only`).
  - `bun run gates --since <ref>` — branch/commit changes since a merge-base plus working tree
    (implies `--affected`); use `bun run gates --since origin/main` for a branch.
  - `bun run gates --scope <path>` — limit changed paths to your own repo-relative scope
    (implies `--affected`, repeatable); combine with `--only <ids/groups>` to narrow gates.
  - `bun run gates plan --affected` (or `--dry-run`) — inspect selected gates and fresh/run
    status without executing anything.
  - On failure fix the reported gate and rerun only the printed `bun run gates --only <gate-id>`
    command (or a tight `--scope`/`--only` selection). Passed gates stay fresh in
    `.cache/gates/state.json`; never delete the cache to "force" progress, and never pass
    `--force`/`--no-cache` unless the operator asks.
  - Concurrent gate processes share a global slot limit (`HARNESYS_GATE_SLOTS`, default
    `min(4, cpus)`), reuse a fresh concurrent pass for the same gate, serialize heavy gates, and
    merge state updates under a lock. Do not bypass or disable these locks.
- Local hooks are installed automatically by `bun install` (reinstall with
  `bun run docs:site:hooks`): pre-commit runs only fast docs gates
  (`check-doc-freshness --no-review`, `docs:check`, `skills:check`); commit-msg validates the
  changed-area docs review. Heavy lint/typecheck/tests/build gates run only in `bun run gates`
  and CI — do not add them to pre-commit. Do not add a pre-push hook (release creates the tag
  before pushing). Never bypass hooks with `--no-verify`.
- Documentation content (also in `apps/docs/README.md` and
  `apps/docs/content/meta/maintenance.md`):
  - Update `apps/docs/content` only when user-visible behavior/contracts change: UI flows,
    labels and validation, defaults, limits, permissions, errors, config/env, API/CLI shapes,
    install/upgrade steps.
  - Do not dump implementation internals into user docs: source file paths, function/type/test
    names, internal ordering details, test plans, refactors, review notes, TODOs/roadmap ideas,
    changelogs or version bumps. Describe what a user/operator/API caller observes and does.
  - Edit the owning page (see `apps/docs/ownership.json`); keep it concise and link the
    canonical page instead of duplicating reference/tool catalog content.
  - Review checks only changed groups. If there is no user-visible impact (refactor, test-only,
    styling-only, version bump), do not invent doc text: acknowledge with
    `bun run docs:site:stamp --changed --ack <ids>` (commit the updated
    `apps/docs/ownership.json`) or a `Docs-Review: <id> — <reason>` commit trailer — never ack
    or stamp unreviewed groups.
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
