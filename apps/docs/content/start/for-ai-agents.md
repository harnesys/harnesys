---
title: "For AI agents"
description: "How this documentation is built, where the raw markdown and machine-readable interfaces live, and how to report drift."
order: 7
---

# For AI agents

## How to read these docs

Each page exists as markdown under `apps/docs/content` and is built into static HTML by
`apps/docs/build.tsx`. The build pipeline:

- parses frontmatter `title`, `description`, `order`, and `hidden` (frontmatter is removed from
  the page body);
- renders GitHub-flavored markdown, tables, task lists, footnotes, fenced code with highlight.js,
  math via `remark-math`/KaTeX, and `mermaid` code fences converted into client-rendered diagrams;
- drops a leading H1 from the HTML because the title comes from frontmatter (the raw markdown
  file keeps the body as authored);
- gives H2–H4 headings slugified anchor ids; H2 and H3 appear in the "On this page" table of
  contents;
- rewrites root-relative links and image paths with the configured build base (`--base` or
  `DOCS_BASE`), and opens `http://`/`https://` links in a new tab with `rel="noreferrer noopener"`;
- adds copy buttons to code blocks and renders Mermaid diagrams client side with strict security
  level.

The sidebar is driven by folder `_meta.json` (`title`, `order`) and file frontmatter order. The
documentation navigation is the directory tree under `apps/docs/content`; section index pages are
folder `index.md` files.

## Machine-readable entry points

The static build writes **raw markdown beside every HTML page**:

| Page URL | HTML file | Raw markdown |
| --- | --- | --- |
| `<base>/` | `index.html` | `index.md` |
| `<base>/start/` | `start/index.html` | `start/index.md` |
| `<base>/start/quickstart/` | `start/quickstart/index.html` | `start/quickstart/index.md` |

The raw file contains the page body with frontmatter stripped, headings as authored, and
root-relative links as authored (`/tools/permissions/`), not rewritten with the deployment base.
When fetching raw markdown from a deployment mounted under a subpath (for example `/harnesys/docs/`),
prefix the page path with that base. The build also writes `robots.txt` with `User-agent: *` and
`Allow: /`. It does not generate an `llms.txt`, sitemap, or search index, and the HTML does not
advertise an alternate markdown link — construct the `index.md` path directly.

Other machine-readable interfaces in the product:

- **OpenAPI document** — the running host serves `/openapi.json` (OpenAPI 3.1) generated from its
  controllers and shared request/response schemas.
- **REST API** — routes are mounted under `/api`; liveness is `/health/live`, readiness
  `/health/ready`, metrics `/metrics`, and host app health `/api/health`. See
  [API reference](/api/) and [Auth](/api/auth/).
- **CLI** — `harnesys help` prints usage; `harnesys --version` prints the version. See
  [CLI reference](/cli/reference/).
- **Shared contracts** — `packages/contracts` exports the Zod schemas used by the server and web
  UI; see [Contracts](/api/contracts/).

## Grounding answers in source

Documentation pages are based on the repository: server controllers/use-cases/domain ports,
Zod contracts in `packages/contracts`, UI components and validation strings in `apps/webui`,
configs and Compose files in `deploy/`, scripts in `scripts/`, release workflows, and CLI sources.
When docs and implementation disagree, verify against the code and tests. Useful source areas:

- `apps/server/src/app/api/rest` — REST controllers and schemas, including the source of
  validation messages and error behavior.
- `apps/server/src/app/application` and `domain` — use-cases, limits, defaults, and domain rules.
- `apps/server/src/app/infra` — persistence, filesystem layout, secret/vault handling, fleet,
  add-ons, tool runtime.
- `packages/contracts/src` — shared schemas and constants (limits, enums, defaults).
- `apps/webui/src/features` and `pages` — UI labels, onboarding flows, validation messages, and
  settings navigation.
- `apps/desktop/src-tauri` and `scripts` — desktop shell, sidecar spawn, updater, release steps.
- `deploy/` — Dockerfiles, Compose files, environment examples, and startup scripts.

## Working with Harnesys through agents

The desk includes an assistant (the sparkles button) that can explain screens and perform setup
steps using the same agent runtime. Built-in system skills are synced from the bundled assets
into `HARNESYS_HOME/skills` at startup; the `harnesys-system` skill is the in-app platform manual
for entities, UI locations, and tool groups. Agents operate through tools governed by their
capabilities, permission rules, and approvals.

External agents and scripts can drive Harnesys through the CLI or HTTP API: authenticate with
`harnesys login <relayUrl>` or the session login/refresh endpoints (access bearer token plus an
HTTP-only refresh cookie), then call routes with the appropriate `x-org-id` scope where required.
Read [API auth](/api/auth/) and [CLI](/cli/) before automating; raw markdown pages here give you
the same facts as the rendered docs.

## Reporting doc drift

If a page contradicts the code, include:

1. the docs source path (`apps/docs/content/<section>/<page>.md`) or deployed URL;
2. the code path, config, schema, or test that shows the actual behavior;
3. the observed behavior or error, and the version/commit if known.

Open an issue or pull request against the repository (`harnesys/harnesys`) with those details.
The docs site is built from `apps/docs/content`; see [Documentation maintenance](/meta/maintenance/)
for the build, ownership, and `Docs-Review` changed-area review notes.
