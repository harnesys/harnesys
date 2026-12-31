---
title: "Organization skills"
order: 2
description: "How organization-owned skills are stored, created, installed, updated, enabled for agents, shared, and tracked from the Skills settings page, API, and skills tool."
---

## Storage

Organization skills live on the server host at:

```text
<HARNESYS_HOME>/orgs/<orgId>/skills/<name>/SKILL.md
```

The directory name is the skill name for skills created in the app: kebab-case matching `^[a-z0-9][a-z0-9-]*$`. Skill directories are created with mode `0700`. Supporting files (typically `references/*.md`) sit in the same directory and are copied with installed skills.

Skills installed from a git repository also contain a hidden sidecar file `.harnesys-skill.json`:

```json
{
  "url": "https://github.com/acme/skills",
  "ref": "main",
  "subPath": "skills/release-checklist",
  "revision": "a1b2c3d4e5f6...",
  "installedAt": "2026-01-15T10:00:00.000Z"
}
```

`url`, `subPath`, `revision`, and `installedAt` are required; `ref` is present when a branch, tag, or commit was specified. A valid sidecar makes the skill updateable (`canUpdate: true`) and surfaces an **installed** chip with **Installed from** URL in the UI. A missing or malformed sidecar means the skill is treated as locally created (`canUpdate: false`).

Clone staging during discovery, install, and update happens under `<HARNESYS_HOME>/data/orgs/<orgId>/skills-staging/<uuid>` and is removed after each operation.

The catalog merges system, host, organization, plugin, and source skills with priority `system > org > host > plugin > source`; see [Skills overview](/skills/#skill-scopes). Organization entries report `origin: { kind: "org" }`, `canDelete: true`, `loadable: true`, and any lint warnings. Invalid `SKILL.md` files are skipped when listing.

## Installing and editing

Open **Settings → Skills** (organization settings, **Agent setup** group). The page header is **Skills**, with a count and the description "Personal, organization, system, host, plugin and source skills, in load priority." Actions in the header are **Reload**, **Install**, and **New skill**. A **Personal** section shows the caller's own skills with **Personal skill** (create), **Edit**, and **Delete**; these live under `<HARNESYS_HOME>/orgs/<orgId>/users/<userId>/skills/` and never appear for other members. Agents create and update them with `skills` `action: "create"`/`"update"` and `scope: "personal"`; the same surface is available at `/api/orgs/:orgId/me/skills`.

### New skill

**New skill** and **Personal skill** open the same skill editor dialog used to edit skills, in create mode: the **Instructions** tab holds **Name**, **Description**, **When to use**, and **Instructions**, and the **Files** tab edits supporting files (`{ path, content }`). **Name** must match `^[a-z0-9][a-z0-9-]*$` (placeholder `writing-plans`); description, when-to-use (max 500 characters), and instructions are required, and instructions show the same one-page size hint as the editor. **Create skill** calls `POST /api/orgs/:orgId/skills` (or `POST /api/orgs/:orgId/me/skills` for personal skills) with `{ name, description, whenToUse, instructions, files? }`. The server writes the `SKILL.md` with JSON-quoted frontmatter strings, writes any supporting files, and rejects lint errors (`skill lint failed: ...`) or duplicates (`skill <name> already exists`). Success invalidates the plugin/skills runtime, publishes a `changed` skills event to open browsers, and shows the toast `Skill created` (or `Personal skill created`).

### Editing, versions, and deleting

Organization and personal skill rows have an **Edit** action that opens the skill editor. The editor edits description, when-to-use, Markdown instructions, and supporting files (full list as `{ path, content }`), and shows a one-page size hint for instructions. For organization skills it also shows **History** with proposals, version diffs, and **Restore**, plus an optional change note; **Save version** calls `PATCH /api/orgs/:orgId/skills/:name` with any of `description`, `whenToUse`, `instructions`, `files` and optional `note`; the server lints the merged document, rewrites `SKILL.md` and supporting files, records a new version, invalidates plugin/skill caches, and publishes a skills `changed` event. Personal skill edits hide **History** and the change note and **Save changes** calls `PATCH /api/orgs/:orgId/me/skills/:name`, updating the personal skill directly with no version history.

Version history lives under `<HARNESYS_HOME>/orgs/<orgId>/skill-history/<name>/<version>.json`. Existing skills without history get a baseline version 1 when first read, edited, or listed; on-disk edits detected later are recorded as a `manual` version. Read versions with `GET /api/orgs/:orgId/skills/:name/versions`, fetch one with `GET :name/versions/:version`, compare two with `GET :name/diff?from=&to=`, and restore one with `POST :name/rollback` (`{ version }`), which applies the old snapshot as a new `rollback` version instead of rewriting history. `GET :name` returns the current detail: skill metadata, instructions, supporting files, and current version.

Reads sit behind org access and desk read; create, update, rollback, delete, install, and reload require `agent.manage`. Reload (`POST /api/orgs/:orgId/skills/reload`) still invalidates tier and plugin caches (`Skills reloaded`).

### Skill update proposals

A skill update proposal is a reviewable draft of an edit created by an agent (or another caller) without touching the skill. The `skills` tool `action: "propose_update"` takes `name`, required `rationale`, and any of `description`, `whenToUse`, `instructions`, `files`; it records the proposal with base snapshot, base version, author, optional thread id, and proposed fields, and returns `{ proposalId, skillName, baseVersion }`. Proposals are stored under `<HARNESYS_HOME>/orgs/<orgId>/skill-proposals/<id>.json`.

Pending proposals appear in **Inbox** as kind `skill_update` (section **Skill updates**) with a diff and **Approve & save version** / **Reject** actions; creating a proposal sends the organization owners a `skill_update` notification (toast and desktop/push where enabled). The API is under `/api/orgs/:orgId/skill-proposals`: list (`?status=&skillName=`), get `:id`, `POST :id/approve`, and `POST :id/reject` (`{ note? }`). Approving applies the proposed fields through the same linted update path with source `proposal`, stores `appliedVersion`, audits `skill.proposal.approved`, and wakes the originating thread agent when the proposal has a thread id; rejecting records `decidedNote`, leaves the skill untouched, audits `skill.proposal.rejected`, and wakes the thread agent with the owner comment (or states that no comment was provided). The skill editor's **History** tab lists proposals with their status, rationale, and owner comment alongside versions. Skill create/update/rollback/proposal actions also append audit events (`skill.created`, `skill.updated`, `skill.rolled_back`, `skill.proposal.created`, `skill.proposal.approved`, `skill.proposal.rejected`). In a thread, **Improve skill…**, the message **Teach** ✨ action, and `/improve-skill` in the composer ask the agent to call `skills` `get` and `propose_update` for the chosen skill; the picker and the Improve skill dialog include search and a pencil to edit an organization skill in place, so the owner always reviews the diff in Inbox before anything changes. `/create-skill` in the composer and **Create skill** in the skill picker footer ask the agent to review the latest successfully completed work, reflect on what worked and what was wasted, then call `skills` `create` with a reusable new organization skill — or `propose_update` instead when an existing skill already covers that kind of task.

**Delete** appears on organization rows. The confirmation dialog reads `Delete skill "<name>"?` / "The skill directory is removed from this organization." with **Delete**. It calls `DELETE /api/orgs/:orgId/skills/:name`. Only origin `org` skills can be deleted; other tiers fail with `skill is managed outside the organization: <kind>` (for example `system`, `host`, `plugin`, `source`). Removing the directory deletes the whole skill including supporting files.

### Installing from a repository

**Install** opens the **Install skills** dialog ("Browse the public skills registry or paste a git repository, then pick the skills to copy into this organization.") with tabs **Registry** and **Git URL**. Both paths run discovery first, then installation:

1. **Discover** (`POST /api/orgs/:orgId/skills/discover`, body `{ url, ref? }`): clones the repository at the optional ref into staging, records the resolved commit `revision`, and scans for `SKILL.md` files. The scan (shared with plugins) walks up to depth 12, at most 500 skill directories and 20,000 entries, skips symlinks, respects `.gitignore` and `.harnesysignore`, and ranks candidates inside conventional containers (`""` root, `skills/`, `skills/.curated/`, `skills/.experimental/`, `skills/.system/`, `.agents/skills/`, `.claude/skills/`, up to three levels deep) ahead of other directories. Each candidate has `{ name, description, subPath, outsideContainer, invalidReason? }`; parse failures are returned in `diagnostics` instead of candidates.
2. **Review**: the dialog shows the picked search hit (if any), **Skills in this repository** (or **More skills in this repository** when a hit is picked), and **Outside standard skill directories**. Duplicate-name candidates are disabled with a badge. **Select all** / **Clear all** toggles selectable candidates, and skipped scan entries are listed under `N entries skipped while scanning`. **Install N skills** sends `POST /api/orgs/:orgId/skills/install` with `{ url, ref?, revision, selections: [subPath...] }`.
3. **Install**: the server re-clones the repository and verifies the commit still equals `revision`; if the branch moved it fails with `revision-changed — rerun discover and retry`. Each selection is resolved to a candidate (`'.'` for repository root); the skill is written to `orgs/<orgId>/skills/<sanitized-name>` with the sidecar, then the server verifies the written skills are present in the loaded registry (`skill was written but not loaded: ...`). If any name conflicts, the whole batch is rolled back and the error reports `conflicts`; success returns `{ installed, conflicts: [] }` and the UI invalidates the list (toast `Skill installed` or `Installed N skills`). Selections may also use a candidate `name` or path suffix when unique; ambiguous or missing selections fail with `cannot resolve skill "<selection>" (<reason>): <candidates> — pass "skill" as the full subPath of one candidate, e.g. "<example>"`.

**Git URL** accepts any git URL (public or SSH-reachable) plus an optional **Branch or tag** (`ref`, max 128 characters). GitHub `owner/repo` shorthand is accepted by the API and expanded to `https://github.com/owner/repo.git`. The repository URL field requires at least 3 characters (`Repository URL is required`).

### Updating installed skills

Repository-installed rows have an **Update** action when `canUpdate` is true. `POST /api/orgs/:orgId/skills/:name/update` reads the sidecar, clones `url` at `ref`, finds the candidate at the recorded `subPath` (must still be valid; otherwise `skill not found in repository at <subPath> — rerun install instead`), replaces the skill directory's files with the candidate, writes a new sidecar with the new `revision` and `installedAt`, and returns the refreshed skill (`Skill updated`). If the sidecar is missing the call fails with `skill was not installed from a repository`. Because Update removes the destination and copies the new files in place, it is a replace of the skill content with that repository version; there is no merge or diff preview.

### The `skills` management tool

Agents granted the `skills` pack tool (group `skills`, side effect write; `operationsFor` maps actions to `network`/`fs.write` requirements) can manage organization skills directly:

| Action | Parameters | Behavior |
| --- | --- | --- |
| `list` | `tier?` (`org`, `system`, `host`, `source`, `plugin`), `query?`, `limit?` (default 100, max 200), `offset?` | Lists visible skills as compact entries with origin, install URL, and update flag. Returns `{ skills, count, total, offset, limit, nextOffset? }`. |
| `search` | `query` (≥ 2 chars), `limit?` (default 10, max 50) | Searches the public `skills.sh` registry; returns ranked hits and `degraded`/`hint` when unavailable. See [Skill search and install](/skills/marketplace/). |
| `create` | `name`, `description`, `whenToUse`, `instructions` | Same linted creation as **New skill**; returns `{ name, warnings? }`. |
| `get` | `name` | Returns full skill text: `name`, `description`, `whenToUse?`, `instructions`, `files`, `version`. |
| `history` | `name` | Returns `{ skillName, versions, proposals }` for one org skill: version summaries plus proposal decisions with status, rationale, changed fields, and owner comment (`decidedNote`). |
| `update` | `name`, any of `description`, `whenToUse`, `instructions`, `files`, optional `note` | Lint-validated edit of an organization skill; saves a new version with source `agent` and returns `{ name, version, warnings? }`. Requires `fs.write`; default permission gate asks. |
| `propose_update` | `name`, `rationale`, any of `description`, `whenToUse`, `instructions`, `files` | Creates a pending skill update proposal for Inbox review; returns `{ proposalId, skillName, baseVersion }`. Requires `fs.write`. |
| `delete` | `name` | Deletes an organization-owned skill; other tiers are refused with their tier name. |
| `install` | `source` (git URL or `owner/repo`), `ref?`, `skill?` or `all?` | Discovers then installs into the organization. With several candidates and neither `skill` nor `all`, returns `{ installed: [], candidates }` without installing; a single candidate installs when selection is omitted. |

The tool runs under the run's host tool scope; if no organization scope is available it returns `organization scope is not available`.

For built-in **System** rows, **Reset to bundled** appears when the installed copy differs from the bundled hash; the confirmation reads `Reset "<name>" to the bundled version?` ("Any local edits to this system skill will be lost. The bundled copy from the app is restored.") and calls `POST /api/host/system-skills/:name/restore`. System seeding at server boot copies missing/new bundled skills, removes skills no longer bundled, and overwrites changed or outdated installed copies from the bundle automatically so system skills update on restart without a manual reset; marker `.harnesys-seed.json` in the system skills directory records bundled hashes and timestamps. A system skill edited while the server is running is marked `updateAvailable` until the next restart or **Reset to bundled**. Do not edit system skills in place; create an organization skill instead.

## Enabling

Organization skills are visible to every agent in the organization subject to three organization settings and per-agent fields:

- **`skillsEnabled`** (default `true`, UI **Skills tools enabled (org kill switch)**): when false, `skills_list`, `load_skill`, and the skill context are removed from runs.
- **`skillsPolicy`** (default `open`, UI **Policy: open (all org-visible)** / **restricted (per-agent allowlists)**): under `open`, every visible skill is loadable by every agent; the agent's `skills` list only adds recommendations and sanctions. Under `restricted`, the run's filesystem skill registry (system, host, org, plugin-runtime, and source skills) is filtered to the agent's `skills` allowlist; skill components attached to enabled tool packs are still merged in after that filter.
- **Recommended skills** on the agent (**Configure agent → Capabilities → Skills**): switches store names in `agent.skills`, add a metadata-only `<recommended-skills>` context message, and add the names to the sanctioned set. The pane explains: "Recommended skills are reminders only — every org-visible skill stays available to all agents through skills_list and load_skill. Enabled switches add a compact manifest to the agent context." Source skills appear under **Sources** and are only togglable when loadable.
- **Mode skills** on an active mode are force-loaded in full inside the `<mode>` context message and sanctioned.
- **Requested skills** attached to a message are validated as loadable from the agent's effective catalog (errors: `requested skills are not available: <names>`), added to the sanctioned set, and listed in a `<requested-skills>` block in the user message.
- The Skills page source section also carries **Auto-load** (`skillsSourceAutoLoad`, default `true`); when off, source skills stay listed but show **not loadable** and are excluded from run registries.

The per-agent effective view is exposed by `GET /api/orgs/:orgId/skills/effective?agentId=...`. It merges the same catalog, filters source skills to the agent's `sharedSourceIds`, and returns each skill with `granted: agent.skills.includes(name)`. The graph editor and agent Skills tab use it to show the catalog.

## Sharing

There is no direct organization-to-organization skill transfer or publish action in the server. Organization skills are shared in three ways:

1. **Git**: install puts normal files (plus `.harnesys-skill.json`) in the org skills directory; put the skill directory in a git repository and other organizations install it with **Install → Git URL** or the `skills` tool `install`. Updates flow through **Update** using the sidecar.
2. **Agent presets/agent export**: exporting an agent bundle (`ExportAgentBundleUseCase`) collects org-owned skills referenced by any agent in the tree (agent `skills` and mode `skills`), excluding bundled system skills and skills from other origins, and embeds their files and sidecar in the preset body. Importing the bundle installs bundled skills whose dependency action is `install-bundled` unless `installBundledSkills: false` is passed; name conflicts add a warning (`Bundled skill "<name>" conflicted with an existing skill.`) instead of failing the import. See [Presets and templates](/agents/presets/) and [Creating and editing agents](/agents/create/).
3. **Source repositories**: skills committed under `skills/`, `.agents/skills/`, `.claude/skills/`, or similar directories in a connected source appear in every organization that connects that source. This is covered in [Project and source skills](/skills/project/) and [Project skills and MCP](/workspace/project-extensions/).

Plugin- and add-on-contributed skills are owned by those packages; see [Plugins](/integrations/plugins/) and [Add-ons](/integrations/addons/).

## Version control

- **Version history**: organization skills record immutable version snapshots (`create`, `manual`, `agent`, `proposal`, `rollback`, `baseline`) with author and optional note; the editor shows history, diffs, and restore. Deleting a skill still removes its directory immediately and is not versioned; backups remain the way to protect deleted skills. System skills keep their bundled reset behavior, and source skills are versioned by their repository's git history.
- **Installed skills** carry `revision` (commit SHA), `url`, `ref`, and `subPath` in `.harnesys-skill.json`. `updateAvailable` is not computed for org skills; the **Update** action re-resolves the sidecar's ref every time and records the new revision after copying.
- **System skills** use content hashes (`sha256SkillDir`) against `.harnesys-seed.json`. The seed runs on every server start: missing bundled skills are copied, changed or outdated installed copies are overwritten from the bundle, and removed bundled names are deleted from the system directory. `POST /api/host/system-skills/:name/restore` restores one bundled skill immediately and updates its marker entry. The System section header has a **Reset to bundled** button that restores every system skill in sequence (with a confirmation warning that local edits are lost).
- **Source skills** are versioned by the source repository's own git history; the 60-second scan cache refreshes when it expires or on skill reload/invalidation.
- **Runtime version**: `load_skill` returns a 16-character hash `version` of the skill document and file list on every load. It is informational and is not stored as a lock; the next reload in a run sees the latest content.
