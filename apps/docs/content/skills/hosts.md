---
title: "Host skills"
order: 4
description: "Read-only skills loaded from ~/.agents/skills on the server host, how they are discovered, and their limits."
---

## Host-scoped skills

Host skills are directories on the server machine at:

```text
~/.agents/skills/<name>/SKILL.md
```

`~` is the home directory of the user running the Harnesys server. Harnesys does not create or edit this directory; it is shared with other agent tools that follow the `.agents/skills` convention. Host skills are visible to **every organization** hosted by that server, because the host tier cache scans that directory once per process rather than per organization.

They appear in **Settings → Skills** under **Host**, described as "From ~/.agents/skills on this machine, read-only." Each row reports origin `{ kind: "host" }`, `canDelete: false`, `canUpdate: false`, `loadable: true`, and the path. There are no UI actions for host skills.

Priority: host is tier 3, below **system** (5) and **organization** (4) and above **plugin** (2) and **source** (1). A host skill with the same `name` as an organization or system skill is hidden by the higher tier; a host skill overrides plugin and source skills with the same name.

## Discovery

Host skills enter the catalog through `SkillsTierCache.registries()`:

- `FsSkillRegistry` scans `roots: [~/.agents/skills]` with origin `host`. It looks at each immediate child entry as a directory and loads `<entry>/SKILL.md`. Directories without `SKILL.md` and files directly under `~/.agents/skills` are ignored.
- A `SKILL.md` that fails parsing (missing frontmatter, missing `name` or `description`, non-boolean `disable-model-invocation`, empty body) is skipped silently. See [Authoring skills](/skills/authoring/#validation).
- The same parser rules apply: `name` (unique across tiers by priority), `description`, optional `when_to_use`/`whenToUse`, optional `disable-model-invocation`, and a non-empty Markdown body. Host skills do not go through `lintSkill` for display, so no **Lint warnings** section is attached; the parser still rejects structurally invalid files.
- The supporting-file manifest is built from the skill directory: regular files other than `SKILL.md`, skipping dotfiles and symlinks, breadth-first, sorted, up to 200 entries. `load_skill { name, file }` reads only paths in that manifest; `.`/`..` traversal and binary files (NUL byte in the first 8 KiB) are rejected.
- The host tier is cached with the system tier. **Reload** on the Skills page (`POST /api/orgs/:orgId/skills/reload`) invalidates the tier cache and panel lists pick up files added or removed on disk. Skills also reload at the start of `skills_list`/`load_skill` calls.

Runtime use is identical to other skills: host skills appear in `skills_list` with `origin: "host"` and in `skills` `action: "list"` with `tier: "host"`. They are available to agents based on organization policy: under `open` (default) any visible host skill is loadable; under `restricted` the name must be in the agent's `skills` allowlist; `skillsEnabled: false` removes skills tools for the organization. `disable-model-invocation` and sanctions work the same way as for other tiers.

Because host skills are server-host files, a fleet worker or remote host sees only the skills present in `~/.agents/skills` on the machine running its runtime; the web UI lists the host where the server process runs.

## Limits

| Aspect | Limit / behavior |
| --- | --- |
| Location | `~/.agents/skills/<name>/SKILL.md` on the server host. |
| Mutability | Read-only in Harnesys: no create, edit, delete, update, or restore actions. Manage the files directly on the host. |
| Scope | All organizations on that server; visible to any run on that host's runtime process. |
| Directory layout | Immediate child directories of `~/.agents/skills`; nested `SKILL.md` files below that are not scanned for the host tier. |
| Supporting files | Manifest capped at 200 files per skill (`MAX_SKILL_FILES`); dotfiles and symlinks skipped; only manifest paths loadable; binary files rejected. |
| Body size | The parser accepts any non-empty body. The authoring lint limits (20,000 warning, 64,000 error) are not enforced on host skills; keep bodies concise because `load_skill` returns the full body into context. |
| Invalid files | Skipped from listing; no automatic repair. |
| `disable-model-invocation` | Honored: hidden from `skills_list`, `load_skill` returns `NOT_SANCTIONED` unless sanctioned by mode/recommended/requested skills. |
| Reload | Skills page **Reload** or the next `skills_list`/`load_skill` call invalidates and rescans. |
