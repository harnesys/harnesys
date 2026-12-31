---
title: "Documentation maintenance"
description: "How the Harnesys docs are built, how each section is tied to its source files, and how freshness gates keep them in sync."
order: 0
---

# Documentation maintenance

## How docs are built

The user documentation lives as plain markdown in `apps/docs/content`. Each folder has a
`_meta.json` with its navigation `title` and `order`; each page has frontmatter with `title`,
`description`, `order` and optional `hidden`. The page body starts at `##` — the page title
comes from frontmatter.

`apps/docs/build.tsx` renders every page to static HTML in `apps/docs/dist` with React SSR and
the same markdown pipeline as the desk: `react-markdown`, `remark-gfm`, `remark-math`,
`rehype-katex`, `highlight.js` and `mermaid`. The markdown stylesheet is pulled directly from
`apps/webui/src/styles/markdown.css`, `syntax.css`, and the `:root` / `.dark` token blocks of
`theme.css`, so docs and the app cannot drift visually. The build also writes `index.md` next to
every `index.html`, so agents and "view source" can read the raw markdown.

```bash
bun run --cwd apps/docs dev                    # build + serve on http://localhost:4173
bun run --cwd apps/docs build                  # static output in apps/docs/dist
bun run --cwd apps/docs build --base /harnesys/docs/   # subpath deploy
```

The `pages` and `download-stats` GitHub workflows build the docs into `landing/docs` with the
`/harnesys/docs/` base and publish them as part of the landing site. Before uploading the
`github-pages` artifact they delete any left over by earlier attempts of the same run, so re-runs
do not fail with duplicate artifacts. The landing header and footer link to `docs/`.

## Ownership map

`apps/docs/ownership.json` is the contract between documentation and code. Each entry has an
`id`, one or more `docs` globs relative to `apps/docs/content`, one or more `sources` globs
relative to the repository root, and a `fingerprint` of the matched source files at the last
explicit stamp. The fingerprint is no longer checked globally: review is evaluated only for
ownership groups whose source files changed in the current diff (working tree locally, PR/push
base in CI).

Every markdown page must be claimed by exactly one entry, every docs glob and source glob must
match at least one file, and each entry's source files should be the files that determine the
behavior described on those pages. Current groups:

| Group | Pages | Owned source areas |
| --- | --- | --- |
| `start-overview` | root index, start overview/why/use-cases/how-it-works/key-concepts/FAQ | core contracts, shared config, CLI, deploy, desktop |
| `start-onboarding` | quickstart, first-agent | onboarding, agent editor, agent contracts and use-cases |
| `start-ai-agents` | for-ai-agents | docs build, ownership map, freshness script |
| `install` | install/** | deploy files, Tauri shell/updater, PWA, server config, backup |
| `desk` | desk/** | webui features/widgets/pages, settings config, inbox/notifications |
| `threads` | threads/** | harnesys engine, thread contracts, thread UI features |
| `workspace-core` | workspace projects/files/editor/languages/terminal/source-control/previews/project-* | IDE features/widgets, file/git/LSP/preview/source controllers and use-cases |
| `workspace-dashboards`, `workspace-eval`, `workspace-workflows-ui` | dashboards, eval, workflows editor | their webui features, controllers, use-cases, contracts and packs |
| `agents-core` | agents/*.md | agent editor, presets, prompts, modes, memory, structure, agent engine |
| `agents-graph` | agents/graph/** | graph editor, graph engine, expressions, agent-bundle contract |
| `skills` | skills/** | skills controllers/use-cases, bundled skills, skill pack, skill UI |
| `tools` | tools/** | all tool packs, tool registry, permission/approval/file-rule contracts and controllers |
| `knowledge` | knowledge/** | knowledge, memory, search controllers/use-cases, memory packs, memory UI |
| `models` | models/** | providers, model-* endpoints, model UI, usage/limits/capacity |
| `integrations-core`, `integrations-addons` | integrations/** | apps/MCP/plugins/browser and the add-on platform, bundled add-ons, SDK |
| `automation`, `work` | automation/**, work/** | automations, feeds, workflows, boards, issues, dispatch and escalation code |
| `fleet`, `security` | fleet/**, security/** | hosts/fleet/profiles/relay, accounts/orgs/members/vault/audit/content guard |
| `cli`, `api`, `reference` | cli/**, api/**, reference/** | CLI source, all REST controllers, all contracts, config/infra/formats |
| `troubleshooting` | troubleshooting/** | server infra/health/doctor/config, CLI, desktop, deploy, support UI |
| `meta-maintenance`, `meta-markdown-showcase` | meta/** | docs build system, styles, docs assets |

When you add a page under an existing folder, existing globs usually claim it automatically.
When you add a folder, add it to an entry (or a new entry) in `ownership.json` and review the
affected docs; no global fingerprint refresh is needed.

## Review guards

The review guard is `scripts/check-doc-freshness.ts`, exposed as:

```bash
bun run docs:site                          # check ownership/links/frontmatter + review changed groups
bun run docs:site:stamp --changed          # stamp only changed groups whose docs changed
bun run docs:site:stamp --changed --ack desk   # explicitly ack changed groups with no doc impact
bun run docs:site:stamp --only agents-core # stamp selected reviewed groups
bun run docs:site:hooks                    # git config core.hooksPath .githooks (once per clone)
```

What `docs:site` checks:

1. **Ownership coverage** — every markdown page belongs to exactly one ownership group, and every
   docs glob and source glob matches at least one file (deleted code areas are reported).
2. **Changed-area review** — only ownership groups whose source files changed in the current diff
   (working tree locally, `DOCS_BASE_REF` in CI) are checked. Each such group must satisfy one of:
   the group's docs changed in the same diff, a fresh stamp exists for all its sources, or the
   commit carries a `Docs-Review: <group> — <reason>` trailer (or `--ack` locally). Unrelated
   groups are never reported stale just because their broad source globs overlap other work.
3. **Frontmatter and structure** — every page has `title`, `description`, `order`, and at least
   one level-2 heading.
4. **Links** — every root-relative link and `#anchor` resolves to an existing page and heading
   (code fences and inline code are ignored; `/assets/*` image URLs are not doc links).

The guard is wired into `bun run gates` as `check:docs-site` (and a `check:docs-build` gate
builds the static site). The `check:docs-site` gate derives its input files from every `sources`
pattern in `apps/docs/ownership.json` (expanding globs), so adding or changing an ownership source
automatically invalidates the gate instead of relying on a hand-maintained parallel input list. CI
checks out full history and sets `DOCS_BASE_REF` to the PR base SHA or the pushed commit's parent,
so the review check covers exactly the changes being integrated. CI runs `bun run gates --jobs 4
--plain` with a content-addressed cache; that single gate run covers docs checks, docs build,
tool/skill catalog checks, lint, typecheck, tests, and the build smoke (`check:build`, which
compiles host/web/cli, smoke-tests the compiled host, and builds the SDK and WebUI client).

While implementing, use scoped gates only: `bun run gates --affected`, `--since <ref>` for
committed branch changes, `--scope <path>` for your own changed paths, `--only <selectors>` for a
specific gate, and `plan --affected` to inspect selection without running. Heavy `check:build` and
e2e gates are skipped by `--affected` unless selected explicitly; full `bun run gates` is for the
operator before pushing/releasing and for CI. Concurrent gate processes share a global slot limit
(`HARNESYS_GATE_SLOTS`, default `min(4, cpus)`), reuse a fresh concurrent pass for the same gate,
serialize heavy gates, and merge state updates under a lock; failed gates are rerun individually
with the printed `bun run gates --only <gate-id>` command while passed gates stay fresh.

`bun install` installs the repository hooks automatically via `postinstall` (outside a git
checkout the installer is a no-op, so Docker builds that copy only package manifests keep
working); reinstall manually with `bun run docs:site:hooks`. The `.githooks/pre-commit` hook runs
only the fast documentation gates — structural `docs:site --no-review`, `docs:check`,
`skills:check` — and fails with an agent-readable fix hint. Heavy lint, typecheck, check, test
and build smoke gates stay in `bun run gates` and CI, so commits stay fast. The hook unsets Git's
repository-local `GIT_*` variables so spawned test repositories resolve their own repository.
`.githooks/commit-msg` runs the changed-area review check with the commit message so
`Docs-Review` trailers work, and prints the same update-or-acknowledge guidance on failure.
There is no pre-push hook: `bun run release` runs `docs:site` and `bun run gates --plain` as
preflights before rewriting anything, so a failed check leaves version files and tags untouched.
It then syncs literal previous-version references under `apps/docs/content` to the new version,
runs structural docs validation (version bump is mechanical), and commits the docs changes with
the version bump; the docs-only pre-commit hook runs as usual and any failure before the release
commit restores the rewritten files. Release-version fields are normalized out of gate
fingerprints so the next gate run stays fresh across a version bump.

Recommended workflow after changing behavior or contracts:

1. Run `bun run docs:site` and read the list of changed groups needing review.
2. Decide whether the change alters user-visible behavior (UI flow/labels/validation, defaults,
   limits, permissions, errors, config/env, API/CLI shapes, install/upgrade steps). If it does,
   open only the affected pages under `apps/docs/content`, verify every affected statement
   against the code, and update the prose, tables, examples and diagrams.
3. If there is no user-visible impact — internal refactor, test-only, styling-only or version
   bump — do not invent doc text. Run `bun run docs:site:stamp --changed --ack <ids>` (commit
   the updated `apps/docs/ownership.json`) or add `Docs-Review: <id> — <reason>` to the commit
   message. `docs:site:stamp --changed` records fingerprints only for reviewed changed groups
   when you want the stamp in the commit. Never ack or stamp an unreviewed group.
4. Run `bun run gates --only check:docs-site,check:docs-build` (or `bun run docs:site`).
5. Before pushing or releasing, run plain `bun run gates` (no `--force`) so only stale gates run.

The review check proves a change to a documented area was either paired with doc edits or
explicitly acknowledged — it does not verify prose correctness. Never add a `Docs-Review` ack or
stamp a group you have not reviewed.

## What belongs in the docs

User-facing documentation explains what a person, operator, integrator, or agent caller can
observe and do with Harnesys. Keep pages focused on that contract.

Include:

- UI flows, visible labels, validation messages, defaults, limits, permissions and errors.
- Config/env variables, CLI commands and flags, API endpoints and request/response shapes,
  install, upgrade, backup and troubleshooting steps.
- Short examples and diagrams when they make user behavior or a flow clearer.

Do not include:

- Internal implementation details: source file paths, function/type/test names, module
  structure, execution ordering of private internals, test plans or code-review notes.
- TODOs, roadmap ideas, speculative behavior, changelogs or version-bump narration.
- Duplicated reference material from tool/skill catalogs or another page; link the canonical page.
- A page or paragraph just because a code area changed. If the change has no user-visible
  impact, acknowledge the review group instead of adding filler.

## Writing style

- Write for a reader who is configuring or using Harnesys. Explain what a feature does, where it
  lives in the UI/CLI/API, which options and defaults exist, what it enforces, and what happens on
  failure.
- Write in English, in clear prose. Use tables for options, permissions, endpoints and defaults;
  short fenced examples for configs/commands; Mermaid diagrams where a flow or relationship is
  clearer as a picture. Avoid filler, marketing language, and invented motivation.
- State facts from code: exact labels, endpoints, keys, limits and error strings. If code and copy
  disagree, document actual behavior and mention the mismatch in the PR.
- Keep pages focused: link to the owning section instead of duplicating a topic.
- Frontmatter `description` is a single factual sentence used for metadata.

## Review checklist

- [ ] `bun run docs:site` passes (no broken links/anchors, no unowned pages, changed groups reviewed).
- [ ] Every changed behavior has a matching doc edit, including defaults and limits.
- [ ] Examples use real paths, flags, env vars and JSON/CLI shapes from the code.
- [ ] Mermaid diagrams render and do not contain raw characters that break parsing.
- [ ] Cross-links point at the canonical page rather than a duplicate explanation.
- [ ] `bun run --cwd apps/docs build` succeeds before opening the PR.
