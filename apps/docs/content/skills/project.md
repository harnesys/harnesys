---
title: "Project and source skills"
order: 3
description: "How skills committed to project source repositories are discovered, loaded, merged with other tiers, and exposed to agents."
---

## Project skills come from sources

Harnesys does not have a separate per-project skill store or a project-scoped skills directory inside the app. "Project skills" are **source skills**: `SKILL.md` files discovered in repositories attached to the organization as sources. Creating a skill from the Skills page writes an organization skill (`<HARNESYS_HOME>/orgs/<orgId>/skills/<name>/SKILL.md`), not a project file; see [Organization skills](/skills/org/). To add a project skill, commit a skill directory to the repository; it appears under **Settings → Skills → Sources** after scanning.

The complete scanning rules live in [Project skills and MCP](/workspace/project-extensions/). In short:

- Every non-ignored directory containing `SKILL.md` can be a candidate. Conventional containers are preferred: repository root, `skills/`, `skills/.curated/`, `skills/.experimental/`, `skills/.system/`, `.agents/skills/`, and `.claude/skills/` (up to three levels below a container).
- Scanning runs on the server's local checkout, skips symlinks and ignored paths (`.gitignore` and `.harnesysignore`), and caps a repository at depth 12, 500 skill directories, and 20,000 entries. Scan results are cached per source root for 60 seconds.
- A `SKILL.md` outside the conventional containers is still discovered but marked `outsideContainer` and gets source-origin lint warnings on the Skills page.
- Within one repository, duplicate names are resolved by rank: container location first, then shallower depth, then lexicographic path; the losing directories are reported as `duplicate-name` diagnostics in the install review.

Source skills are read-only in the UI: no **Update** or **Delete** actions. Changing or removing the file in the repository and reloading (or waiting for the 60-second cache to expire) is the way to update them.

## Discovery and loading

Source skills are listed on the Skills settings page with origin `{ kind: "source", sourcePath, sourceName, relativePath, outsideContainer }`. The row shows a chip with the source name, plus **Description**, **When to use**, **Path**, and **Lint warnings** sections when present. They are included in the merged catalog for `skills` `action: "list"` (`tier: "source"`) and in per-agent effective skills, subject to the agent's shared source access.

Whether a source skill can be loaded is controlled by **Auto-load** (`skillsSourceAutoLoad`, default `true`) on the Skills page:

- On: the skill is `loadable: true`; the run composes source registries for the sources in the run scope on top of the system/host/org/plugin registry.
- Off: the skill remains listed on the Skills page with a **not loadable** chip, and `composeRunSkills` returns only the organization/plugin skill registry. Agents cannot load it.

The Skills page **Reload** button invalidates tier and plugin caches and returns a fresh merged list; source scans refresh when their per-root 60-second cache expires or when the source adapter cache is invalidated. Editing `SKILL.md` on disk does not notify the server; reload the Skills page or rerun discovery.

## Precedence

Source skills have the lowest origin priority in both the catalog and the runtime registry:

```text
system (5) > org (4) > host (3) > plugin (2) > source (1)
```

If a source skill has the same `name` as a system, organization, host, or plugin skill, the higher-priority entry is the one listed and loaded; the source skill does not shadow it. Source skills never outrank project-specific organization skills, which is why an organization skill with the same name as a repository skill wins.

The runtime registry composes sources only when `skillsSourceAutoLoad` is on and the run has source refs. `load_skill` name resolution accepts exact ids and unique `<prefix>:<name>` suffixes; a source skill with a collision at runtime (for example two source roots defining the same name) can make the short name ambiguous (`AMBIGUOUS_SKILL`), in which case use the exact id as returned by `skills_list`.

## Agent access

Source visibility has two layers:

1. **Source access**: `GET /api/orgs/:orgId/skills/effective?agentId=...` filters source skills to the sources in the agent's `sharedSourceIds` ACL, then adds `granted: agent.skills.includes(name)`. The agent's Capabilities → Skills tab (and the Skills page's effective view) lists those skills under **Sources** with a `source · <sourceName>` chip. Source skills with `loadable: false` have their switch disabled.
2. **Organization skill policy**: under `skillsPolicy: "open"` (default), all org-visible skills, including source skills from the agent's accessible sources, can be loaded through `skills_list`/`load_skill`; under `restricted`, the filesystem registry is filtered to the agent's `skills` allowlist. The `skillsEnabled` kill switch removes the skills tools entirely.

During a run, the runtime composes `composeRunSkills` with the organization/plugin skill registry (`plugin.skills`, which already contains system, host, org, and plugin tiers) plus a `FsSkillRegistry` for each source root attached to the run scope, ordered by source name. Recommended source skills listed in `agent.skills` are loaded into the `<recommended-skills>` context message like other recommended skills; mode skills are force-loaded into the `<mode>` directive. Source skill content is not granted access to the source's tools or files beyond the agent's normal permissions — loading a skill only injects instructions.

For related workspace concepts, see [Projects and sources](/workspace/projects/), [Project skills and MCP](/workspace/project-extensions/), and [Authoring skills](/skills/authoring/).
