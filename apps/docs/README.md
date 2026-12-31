# Harnesys docs (`apps/docs`)

User-facing documentation site. The content is plain markdown in [`content/`](content); the
static build renders it with the same markdown styles and components as the Harnesys desk
(`apps/webui/src/styles/markdown.css`, `syntax.css`, and design tokens from `theme.css`).

## Commands

```bash
bun run --cwd apps/docs dev     # build + serve on http://localhost:4173
bun run --cwd apps/docs build   # static output in apps/docs/dist
bun run --cwd apps/docs build --base /harnesys/docs/   # subpath deploy (GitHub Pages)
bun run --cwd apps/docs typecheck
```

`dist/` contains `index.md` next to every `index.html` so agents and "view source" can read the
raw markdown. CI builds the docs into the landing site under `/docs`.

## Adding pages

- One `.md` file per page, `index.md` is the folder landing page.
- Each folder has `_meta.json`: `{ "title": "Agents", "order": 4 }`.
- Frontmatter: `title`, optional `description`, optional `order` (index is `0`), optional
  `hidden: true`.
- Internal links are root-relative site paths, e.g. `/agents/graph/nodes/`.
- The page title comes from frontmatter; the markdown body starts at `##` (a leading `#` is
  ignored). H2–H4 get anchor ids and H2/H3 appear in "On this page".
- Supported markdown: GitHub-flavored markdown, tables, task lists, footnotes, fenced code with
  highlight.js, math via KaTeX, and `mermaid` diagrams. See
  [`content/meta/markdown-showcase.md`](content/meta/markdown-showcase.md).

## Content rules

- Source facts from the codebase, not from older `docs/*.md` files.
- Document only user-visible behavior, defaults, limits, errors, permissions, UI/API/CLI usage
  and operator steps.
- Do not paste implementation internals into user docs: source paths, function/type/test names,
  code structure, test plans, refactors, review notes, TODOs/roadmap ideas, changelogs or
  version bumps. If the change has no user-visible impact, do not edit a page — acknowledge the
  review group instead.
- Edit the existing owning page and link canonical pages instead of duplicating content.
- Keep docs current via the ownership map and freshness gates described in
  `content/meta/maintenance.md`.

## Keeping docs in sync

Docs are owned by code areas in [`ownership.json`](ownership.json). Each entry maps doc globs to
source globs and stores a fingerprint of the last explicitly stamped review. Review is checked
only for groups whose source files changed in the current diff, not globally.

```bash
bun run docs:site                    # check ownership, frontmatter, links/anchors + changed-group review
bun run docs:site:stamp --changed    # stamp changed groups whose docs changed
bun run docs:site:stamp --changed --ack <id>  # ack changed groups with no doc impact
bun run docs:site:stamp --only <id>  # stamp selected reviewed groups
bun run docs:site:hooks              # reinstall the pre-commit and commit-msg docs guards
```

`bun install` installs the hooks automatically via `postinstall` (safe no-op outside a git
checkout). `bun run gates --only check:docs-site,check:docs-build` runs the same docs gates as CI.
CI checks full history and sets `DOCS_BASE_REF` so only changed groups are checked; it also runs
the tool/skill catalog checks, lint, typecheck, tests and build smoke via `bun run gates`. The
pre-commit hook runs only the fast docs gates (structure/ownership checks, `docs:check`,
`skills:check`) — heavy gates stay in `bun run gates` and CI. The commit-msg hook accepts doc
edits, fresh stamps, or a `Docs-Review: <group> — <reason>` trailer for changed groups. See
`content/meta/maintenance.md` for the ownership table and workflow.
