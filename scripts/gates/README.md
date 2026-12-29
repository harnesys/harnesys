# gates

Local pre-release gate runner with content-addressed result reuse.

`bun run gates` runs the same checks as the release/CI gates (lint, per-workspace
typecheck, custom checks, and unit tests), but skips gates that passed before for
an identical set of inputs. Fixing one failed area reruns only that area; freshly
passed blocks stay skipped until one of their inputs actually changes.

## Commands

```sh
bun run gates                          # run all default gates, reuse fresh passes
bun run gates --force                  # run every selected gate even if cached
bun run gates --no-cache               # ignore cache, do not write state
bun run gates --keep-going             # run all gates even after a failure
bun run gates --plain                  # plain line output (no live progress UI)
bun run gates --affected               # only gates/specs in the impact radius of uncommitted changes
bun run gates status                   # fresh / stale / failed / never per gate
bun run gates list                     # gate ids, groups and commands
bun run gates reset                    # clear cached results
bun run gates reset --only typecheck   # clear selected cached results
```

`bun run check` is now an alias for `bun run gates`. Gates never modify files;
run `bun run lint:fix:safe` separately when you want Biome's safe fixes.

## Selecting and skipping blocks

Selectors match a gate id, a group, or a glob (`*`, `?`). They can be repeated
or comma-separated.

```sh
bun run gates --only typecheck:apps/server,test:server/application/issues
bun run gates --only lint --force                     # rerun all lint groups
bun run gates --only test:webui/features/*            # wildcard
bun run gates --skip lint:apps/webui,check:compiler   # skip for this run
bun run gates --include-optional                      # also run e2e + extra checks
bun run gates --only e2e                              # optional gate, explicit
bun run gates --only check:provider-names             # optional extra check
bun run gates --jobs 6 --verbose                      # parallelism and output
```

Default gates: `lint`, `typecheck`, `check` (`persistence-perf`, `compiler`, `build`,
`docs-site`, `docs-build`, `docs`, `skills`), and `test` groups. `check:build` compiles the
host/web/cli binaries, smoke-tests the compiled host, and builds the SDK and WebUI client, so a
local `bun run gates` pass covers the same checks as CI. Optional gates (not run by default):
`test:e2e` and `check:provider-names` (`group extra`).

## CI and hooks

CI runs `bun run gates --jobs 4 --plain` and restores a content-addressed `.cache/gates/state.json`
cache keyed by runner OS, Bun version and commit, so only gates whose inputs changed rerun.
Enable the hooks once per clone with `bun run docs:site:hooks`: pre-commit runs structural
docs/catalog/skill checks plus `bun run gates --affected --plain --skip
check:docs-site,check:build` so affected lint, typecheck, checks and tests block the commit
(the heavy build smoke stays in plain gates/CI). The hook unsets Git's repository-local
`GIT_*` variables so test repositories and source operations spawned inside a hook resolve
their own repository. `bun run release` runs `bun run gates --plain` as a preflight before
rewriting version files and sets `HARNESYS_RELEASE_COMMIT=1` on its mechanical version commit so
the pre-commit hook skips the affected gate run that was just proven; commit-msg validates
changed-area docs review. There is deliberately no pre-push gate hook because `bun run release`
creates the commit and tag before pushing; a failure before the release commit restores the
rewritten version files. Use `--force` only when you deliberately distrust the cache, not as a
normal pre-release step. Test gates pass `--timeout=30000` to Bun so CPU contention from parallel
gates does not turn slow SQLite setup into flaky hook timeouts. Release-version fields in the
five versioned JSON files, `Cargo.toml` and `Cargo.lock` are normalized out of gate fingerprints,
so a version bump does not invalidate every gate on the next run.

## Affected-only run (`--affected`)

`--affected` combines the gate runner with `scripts/impact`: it reads uncommitted
changes (`git diff HEAD` plus untracked files), builds the same weighted
dependency radius as `impact:diff`, and selects only the gates whose inputs or
impacted specs can be affected. Editing a login flow therefore runs login specs
and the affected workspace checks, not chat-settings tests.

- **lint** gates are selected from directly changed files only (unaffected
  workspaces are not linted just because a consumer file is in the radius).
- **typecheck** and **check** gates are selected when either a changed or an
  impacted file matches their inputs.
- **test** gates are selected when one of their specs is changed or in the
  impact radius. The group is narrowed to those specs: `bun test <affected specs>`
  instead of the whole grouped suite, and its fingerprint covers only the
  narrowed spec set. A later normal `bun run gates` still sees the full gate as
  stale and runs all specs.
- Non-code inputs (fixtures, workspace configs) and shared tool configs keep
  their normal behavior; changing one that is part of a test group's inputs
  keeps that whole group selected.
- `--affected` composes with `--only`, `--skip`, `--force`, `--no-cache`,
  `--keep-going`, `--plain` and `--jobs`. With no uncommitted changes it selects
  nothing and exits 0. `--impact` is accepted as an alias.

```sh
bun run gates --affected
bun run gates --affected --only test:scripts --plain
bun run gates --affected --keep-going
```

## Live progress and fail-fast

On an interactive terminal `bun run gates` renders a live dashboard: overall
progress bar with `done/total` and percent, elapsed time, counters
(`done / running / waiting / failed / fresh`), a group checklist with
`done / run / left / fail` columns, and the active/recent gate list (or the full
gate checklist when it fits on screen). `--plain` or `CI=1` switches to plain
line output.

The default is **fail-fast**. On the first failing gate:

- other running gates are interrupted (their process trees are terminated);
- waiting gates are not started;
- the live dashboard is cleared and the failing gate is shown with its full
  output, log path, and the exact command to rerun just that gate:

```sh
bun run gates --only lint:apps/webui
```

The failed gate is stored as `failed`, so the rerun command always reruns it even
though other passing gates stay fresh. Use `--keep-going` if you explicitly want
to collect every failure in one run.

## How freshness works

State lives in `.cache/gates/state.json` (gitignored). Each passed gate stores a
SHA-256 fingerprint of its inputs; the next run recomputes the fingerprint from
current file contents. If it matches, the gate is shown as `SKIP ... fresh` and
does not spend time running. A failed gate is never treated as fresh and always
reruns.

The input scopes are designed to be narrow but safe:

- **lint** groups are per workspace area (`apps/server`, `apps/webui`, `packages`,
  `add-ons`, misc/root) plus the Biome config, plugins and `.gitignore`.
- **typecheck** is one gate per workspace, and includes only that workspace and
  its transitive workspace package dependencies.
- **checks** include their script, the files they read, and shared config.
- **test** groups are discovered from `*.spec.ts(x)` files and grouped by
  workspace area. A test gate fingerprints its spec files, non-code files in the
  same workspace, and the static import closure of its specs. Changing an
  unrelated module does not invalidate it; changing anything it imports does.

Every gate also includes the root configs (`package.json`, `bun.lock`,
`bunfig.toml`, `tsconfig.json`) and the gate tool itself, so tooling changes
invalidate cached results instead of silently reusing old confidence.

Freshness is content-based, not mtime-based: touching a file without changing
its content keeps a gate fresh. Deleting/adding files inside an input directory
changes the resolved file list and therefore the fingerprint.

## Gate output and logs

- Plain mode prints one line per gate; `--verbose` also shows captured output.
- Failed gates print their full output, the rerun command, and write the log to
  `.cache/gates/logs/<gate-id>.log`.
- Exit code is `0` when all selected gates pass or are fresh, `1` when any fail,
  and `2` for usage errors (unknown selector, bad option, etc.).

## Test layout assumptions

Test groups are discovered automatically; new spec files are picked up on the
next run without editing the catalog. Groups with fewer than a threshold number
of specs are merged by layer (for example `server/infra/_misc`) to avoid
starting dozens of tiny `bun test` processes; large areas such as
`server/infra/runtime` or `harnesys/packs/issues` stay separate.
