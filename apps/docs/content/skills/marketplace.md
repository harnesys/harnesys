---
title: "Skill search and install"
order: 6
description: "Search the public skills.sh registry, install skills from git repositories, and share skills through git or agent presets. Harnesys has no hosted skill marketplace or publish action."
---

## What exists

Harnesys does not host a skill marketplace and has no publish, upload, rating, comment, or org-to-org sharing endpoint. What exists is:

- A **read-only search proxy** to the public `skills.sh` registry (`GET /api/skills/search?q=...`), used by the Skills page **Install** dialog and by the `skills` tool `action: "search"`.
- **Git installation**: `discover` clones a repository into staging and scans it for `SKILL.md` files; `install` copies selected skill directories into the organization's skills directory with a `.harnesys-skill.json` sidecar.
- **Sharing by git or agent presets**: put skill directories in a git repository, or export/import an agent preset bundle that embeds referenced organization skills; commit skills to a project source repository for automatic discovery.

The built-in `find-skills` system skill tells agents how to search the registry, present options, install from a repository, or create a skill. See [Built-in skills](/skills/builtin/#find-skills).

## Searching

### Registry endpoint

`GET /api/skills/search?q=<query>` requires `q` to be 2–120 characters after trimming. `SearchSkillsUseCase` calls `SkillsSearchAdapter`, which requests `https://skills.sh/api/search?q=<encoded query>` with a `User-Agent: harnesys/<version>` header and an 8-second timeout.

- Upstream results are capped at 50 hits (`MAX_RESULTS`). Each hit is normalized to `{ id, source, skillId, name, installs, installUrl, isDuplicate? }`, where `id` defaults to `<source>/<name>`, `skillId` defaults to `name`, `installs` defaults to 0, `installUrl` is `https://github.com/<source>`, and `isDuplicate` is included only when true.
- If the `skills.sh` request returns a non-2xx status or throws, the response is `{ results: [], degraded: true, hint: "registry unavailable — install by repository URL instead" }`. A payload with no `skills` array yields `{ results: [] }`.

The `skills` tool `action: "search"` calls the same use case. It requires `query` (at least 2 characters; shorter queries return `{ error: "search query must be at least 2 characters" }`), trims results to `limit` (default 10, max 50), adds `more` when hits were cut, and passes through `degraded` and `hint`.

### Install dialog: Registry tab

**Settings → Skills → Install** opens **Install skills** with tabs **Registry** and **Git URL**.

- The Registry tab shows a search input with placeholder **Search skills by name, topic or author** (`Search the skills registry`), minimum 2 characters, debounced 250 ms. Suggested query chips are `code review`, `pdf`, `tests`, and `changelog`.
- Results are grouped by `skillId` (case-insensitive); the highest-install hit in each group is the primary row and other repositories with the same skill are collapsed under a `+N` badge (toggle button "Show N other repositories with this skill"). Headers show `N skills across M repositories`. Sort toggles are **Best match** (upstream order), **Installs** (descending), and **A–Z** (by name). Install counts are formatted with `k`/`M` suffixes.
- Keyboard: Arrow Up/Down moves the active group, Enter picks it. Clicking a hit starts discovery against `hit.installUrl` (`https://github.com/<source>`).
- When the registry is degraded, a warning notice shows the hint with a **Use git URL** action. Request errors show **Retry**. A query with no matches shows `No skills match "<query>"` and a **Use git URL** button.

## Installing

The installation pipeline is identical for Registry hits, Git URLs, and the agent-facing `skills` tool.

### Discover and review

**Git URL** tab fields:

| Field | Rules |
| --- | --- |
| Repository URL | Required, trimmed min 3 characters (`Repository URL is required`). Any git URL, public or SSH-reachable. `owner/repo` GitHub shorthand is expanded to `https://github.com/owner/repo.git`. For GitHub HTTPS URLs, a repository that returns 404 from the anonymous GitHub API fails with "repository not found (or private): owner/repo — GitHub hides private and missing repos behind the same 404 for anonymous access". |
| Branch or tag | Optional `ref`, max 128 characters (`Ref is too long`); empty uses the repository default branch. |

**Scan repository** (or clicking a registry hit) calls `POST /api/orgs/:orgId/skills/discover` with `{ url, ref? }`. The server clones with `git clone --depth 1`, optionally fetches and checks out the ref (`FETCH_HEAD`) after validating the ref name, and records the commit SHA as `revision`. It then walks the tree using the same `walkSkills` scanner as source skills: symlinks are skipped, `.gitignore`/`.harnesysignore` are respected, and scanning is bounded at depth 12, 500 skill directories, and 20,000 entries. Candidates inside conventional skill containers are ranked first (container location, then shallower depth, then lexicographic path); invalid `SKILL.md` files go to `diagnostics` (`{ subPath, reason }`) while duplicate names remain candidates with `invalidReason: "duplicate-name"` and are disabled in the review.

While scanning, the dialog shows "Cloning the repository and reading SKILL.md files. Nothing is installed until you pick the skills to copy." Errors show **Could not scan <source>** with **Change source** and **Try again**.

The review screen shows:

- The source label and short revision badge (first 7 characters), with **Change source**.
- When the scan came from a registry hit, a **Picked skill card** with the hit's skill name, installs, description, `subPath`, and a checkbox. If the hit's `skillId` does not match any candidate by name or path tail, a warning says `"<skillId>" is not part of <source> at this revision. Pick a skill below or go back and choose another repository.`
- **Skills in this repository** (or **More skills in this repository**) and **Outside standard skill directories** sections, each candidate with name, description, `subPath`, and a checkbox (disabled when `invalidReason` is set). **Select all** / **Clear all** toggles all selectable candidates; the picked hit stays selected when clearing all.
- Collapsible `N entries skipped while scanning` diagnostics.
- **Back** and **Install N skills**.

### Install semantics

`POST /api/orgs/:orgId/skills/install` takes `{ url, ref?, revision, selections }` (`selections`: 1–50 subPaths). The server re-clones the repository, verifies `revision` equals the freshly resolved commit (else `revision-changed — rerun discover and retry`), rescans, and resolves each selection:

- A selection must match a candidate `subPath` directly, or resolve uniquely by path suffix, basename, or `name`; ambiguous or unknown selections fail with `cannot resolve skill "<selection>" (<reason>): <candidates> — pass "skill" as the full subPath of one candidate, e.g. "<example>"`.
- The destination name is the sanitized frontmatter name (lowercase kebab-case, max 64 characters) with the directory basename as fallback.
- Each selected directory is copied to `orgs/<orgId>/skills/<name>` together with a `.harnesys-skill.json` sidecar `{ url, ref?, subPath, revision, installedAt }`. The destination directory is created exclusively; an existing name raises a conflict. If any conflict occurs, every skill created in this request is removed and the request fails with `conflicts`; the UI toast is **Name conflicts with existing skills** with the conflicting names. On success the server invalidates the plugin runtime skills cache, reloads the organization skill registry, verifies each installed name is loaded (`skill was written but not loaded: ...` otherwise), publishes `changed` events, and returns `{ installed, conflicts: [] }`.
- The dialog shows **Skill installed** for one skill or **Installed N skills** and refreshes the Skills page.

Installed skills appear under **Organization** with the **installed** chip, **Installed from** URL, **Update**, and **Delete**. **Update** (`POST /api/orgs/:orgId/skills/:name/update`) re-clones `url` at `ref`, locates `subPath`, replaces the skill directory contents, and writes a new sidecar with the new `revision` and `installedAt`. See [Organization skills](/skills/org/#installing-and-editing) for details and failure messages.

### Agent-side install

The `skills` tool with `action: "install"` accepts `source` (git URL or GitHub `owner/repo`), optional `ref`, and selection:

- `skill`: a name or full `subPath` from the candidate list (same unique-resolution rules).
- `all: true`: install every candidate.
- Neither: if the repository has exactly one candidate it installs that one; with several candidates or none it returns `{ installed: [], candidates: [names] }` without installing, so the agent can ask the user or retry with `skill`.

The tool requires `network` and `fs.write` operation grants for install based on its action-level `operationsFor`; the surrounding permission system may ask the user for approval. Installing writes to the organization skills directory; it does not change agent grants. Under the default `skillsPolicy: "open"` all visible skills are loadable by every agent; under `restricted`, add the installed name to the agent's `skills` allowlist. Search (`action: "search"`) requires the `network` operation. See [Tool permissions](/tools/permissions/).

## Authoring for reuse

1. Write the skill in a directory with `SKILL.md` and any `references/` files following [Authoring skills](/skills/authoring/). Create it quickly with **Settings → Skills → New skill** or the `skills` tool `action: "create"`; the lint checks run on create.
2. Put the skill directory in a git repository. Conventional locations (`skills/<name>/`, `.agents/skills/<name>/`, `.claude/skills/<name>/`, repository root) are ranked ahead of other directories when scanning; other locations are still installable under **Outside standard skill directories**. Keep the directory under the 200-file and 512 KiB export limits.
3. Share the repository URL (and optional ref) so other organizations can **Install → Git URL**. They can update later through the sidecar.
4. To share a set of skills together with an agent, export the agent preset: `ExportAgentBundleUseCase` embeds organization-owned skills referenced by the agent or its modes (excluding system skills) as `AgentBundleSkill` entries with files and sidecar. Importing the preset installs those bundled skills when their dependency action is `install-bundled` (unless the import was called with `installBundledSkills: false`); existing names conflict with a warning rather than an error. See [Presets and templates](/agents/presets/).
5. To make a skill follow a project repository automatically, commit it in the repository and connect the repository as a source; it appears under **Sources** when **Auto-load** is on, with the scanning rules described in [Project and source skills](/skills/project/) and [Project skills and MCP](/workspace/project-extensions/).

There is no Harnesys-side publication step, moderation, or analytics for skills; the public registry search only returns metadata and install always uses the repository's git content.
