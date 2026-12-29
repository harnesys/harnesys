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
- Document user-visible behavior, defaults, errors, and limits.
- Keep docs current via the ownership map and freshness gates described in
  `content/meta/maintenance.md` (to be wired up after the content pass).

## Keeping docs in sync

Docs are owned by code areas in [`ownership.json`](ownership.json). Each entry maps doc globs to
source globs and stores a fingerprint of the source files reviewed last.

```bash
bun run docs:site                    # check ownership, frontmatter, links/anchors, freshness
bun run docs:site:refresh            # stamp reviewed fingerprints
bun run docs:site:refresh --only <id>  # stamp selected groups
bun run docs:site:hooks              # install .githooks (also runs automatically on bun install)
```

`bun run gates --only check:docs-site,check:docs-build` runs the same docs gates as CI. CI also
runs the tool/skill catalog checks, lint, typecheck, tests and build smoke via `bun run gates`;
pre-commit enforces `docs:site`, `docs:check` and `skills:check`, and pre-push runs stale gates.
When code changes, update the affected pages first, then refresh their fingerprints; never
refresh a group without reviewing it. See `content/meta/maintenance.md` for the ownership table
and workflow.
