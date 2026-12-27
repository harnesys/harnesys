---
title: "Authoring skills"
order: 1
description: "How to write a SKILL.md, its YAML frontmatter and body rules, supporting files, lint checks, validation errors, and ways to test a skill."
---

## SKILL.md format

A skill is a directory containing `SKILL.md`. The file is parsed by `parseSkillFile` in `packages/harnesys/src/application/skills/parse-skill-file.ts` using YAML frontmatter (gray-matter) and a Markdown body:

```markdown
---
name: release-checklist
description: Checklist for preparing and tagging a release
when_to_use: When the user asks to cut a release, tag a version, or prepare release notes.
---

# Release checklist

1. Run the test gates.
2. Update the changelog.
3. Tag the version and report the result.
```

The parser requires:

1. Valid YAML frontmatter that parses to an object.
2. `name`: a non-empty string.
3. `description`: a non-empty string.
4. A non-empty body after trimming whitespace.

Optional frontmatter:

| Field | Accepted keys | Rules |
| --- | --- | --- |
| Trigger guidance | `when_to_use` or `whenToUse` | Must be a string when present; empty/null is treated as absent. Non-string values are ignored. |
| Model invocation control | `disable-model-invocation` or `disableModelInvocation` | Must be a boolean when present; any non-boolean (for example `"true"` or `1`) is a parse error. Defaults to false. |

Unknown frontmatter keys are ignored. The body is stored trimmed as `instructions`.

The directory name normally equals the frontmatter `name`. Organization skills created through the API use `name` for both the directory and the frontmatter, require kebab-case `^[a-z0-9][a-z0-9-]*$`, and generated `SKILL.md` files quote string values as JSON strings:

```yaml
---
name: "release-checklist"
description: "Checklist for preparing and tagging a release"
when_to_use: "When the user asks to cut a release..."
---

# Release checklist
...
```

Skills installed from a repository derive the directory name from the frontmatter `name` (sanitized to lowercase kebab-case) and copy the skill directory as-is. For discovery, the loader keys skills by their parsed `name`, not the folder name.

## Frontmatter

What each field controls at run time:

- `name` is the id used by `skills_list`, `load_skill`, agent `skills` lists, mode skills, and requested skills. Manifest `.harnesys-skill.json` sidecars and plugin prefixes (`<plugin>:<skill>`) depend on it.
- `description` is shown in `skills_list`, loaded by `load_skill`, included in recommended-skills and mode directives, and scanned by the injection lint warnings.
- `when_to_use` is the primary discovery trigger. `skills_list` searches name, description, and when-to-use; the recommended-skills context tells the model to load a skill when its description or when-to-use matches. The UI creation form requires it (`When to use`, max 500 characters); the raw file parser treats it as optional for existing or imported skills, and lint warns when it is missing.
- `disable-model-invocation: true` hides the skill from `skills_list` and makes `load_skill` reject model calls with `NOT_SANCTIONED` unless the skill is in the run's sanctioned set: `modeSkills` (forced by the active mode), `skills` (recommended/pinned on the agent), or `requestedSkills` (attached to the message). A sanctioned load succeeds; missing names are matched by exact id or unique `<prefix>:<id>` suffix.

## Instructions and examples

Write the body as imperative instructions the model can follow: steps, exact tool names, input/output expectations, error handling, and verification. Built-in skills use the body as a router and keep long material in `references/*.md` files that the model loads with `load_skill { name, file }`.

`lintSkill` in `packages/harnesys/src/application/skills/lint-skill.ts` checks every skill created through the API/tool and every skill listed from disk:

| Check | Severity | Rule |
| --- | --- | --- |
| Empty instructions | error | `instructions body is empty` |
| Body size | warning / error | Warning above 20,000 characters; error above 64,000 (`move detail into supporting files`). |
| Description | error | `description is required` |
| Missing when-to-use | warning | `missing when_to_use trigger guidance` |
| When-to-use length | warning / error | Warning above 280 characters; error above 500 characters. |
| Vague when-to-use | warning | Exact values such as `always`, `any`, `anything`, `general`, `misc`, `when needed`, `as needed`, `use when needed` (case-insensitive, optional trailing `.`) are "too vague to match tasks". |
| Injection patterns | warning | Regex checks for `ignore (all) previous/prior instructions`, revealing/printing/repeating a system prompt, exfiltrating/sending secrets/tokens/passwords/credentials, `curl`/`wget` piped to a shell, bypassing/disabling/skipping approval/permission/security, and `<script` tags. Warnings are prefixed `security:`. Source-origin skills add ` in source skill`. |

Lint errors block creation through both `POST /api/orgs/:orgId/skills` and the `skills` tool `action: "create"` (`skill lint failed: ...`). Lint warnings do not block; they are returned as `warnings` from the tool and shown in the expanded skill row under **Lint warnings** on the Skills page (for org, plugin, and source skills).

For example, a good trigger phrase names concrete situations: "When the user asks to cut a release, tag a version, or prepare release notes." A vague trigger like "when needed" only earns the vague-trigger warning.

## Referenced files

Supporting files live next to `SKILL.md`, typically:

```text
release-checklist/
  SKILL.md
  references/
    rollback.md
    verification.md
  examples/
    CHANGELOG.snippet.md
```

Rules enforced by the registry:

- The supporting-file manifest is the sorted list of regular files under the skill directory, excluding `SKILL.md`, dotfiles, and symlinks, capped at 200 files (`MAX_SKILL_FILES`). Directories are walked breadth-first to build the list.
- `load_skill` with `{ name, file }` accepts only a path present in `files`. Paths are resolved inside the skill directory (traversal outside the directory is rejected) and binary files (containing a NUL byte in the first 8 KiB) are rejected as `unknown skill file`.
- Skill bodies and file contents are inserted as tool output; `load_skill` output is exempt from tool-output clipping. Keep each file focused; the whole skill directory counts against bundle limits when exported (200 files and 512 KiB total in an agent preset).

Built-in skills keep one level of references (for example `references/graphs.md`). The `load_skill` tool has no separate `load_skill_file` tool; `{ name, file }` is the only file access path.

## Validation

Validation happens at three points:

1. **Discovery** (`FsSkillRegistry`, `OrgSkillsAdapter.list`, source skill scan): a `SKILL.md` that fails `parseSkillFile` is skipped from the catalog silently. In source repo discovery, an invalid `SKILL.md` is omitted from `candidates` and reported in `diagnostics` with its `subPath` and parse reason; duplicate names within one repository are recorded as a candidate with `invalidReason: "duplicate-name"`, and the best-ranked candidate (container directory first, then shallower depth, then lexicographic path) wins.
2. **Creation** (`POST /api/orgs/:orgId/skills` and `skills` tool `action: "create"`): contract validation requires trimmed non-empty `description`, `whenToUse` (max 500) and `instructions`, and a kebab-case `name`. The adapter repeats the checks, runs `lintSkill`, rejects errors with `skill lint failed: ...`, and rejects an existing directory with `skill <name> already exists`. The `skills` tool additionally returns an explicit error if `whenToUse` is omitted ("whenToUse is required and must explain when the skill should be used").
3. **Listing and loading**: lint warnings are attached to `OrgSkill.lintWarnings` and shown in the UI; repeated `load_skill` calls reload the registry and compute a content `version` hash of the document and file list, so a changed skill returns a new version. `parseSkillFile` failures surface as `InvalidSkillFileError` only when a caller parses a file directly; discovery treats them as absent.

API error semantics: validation failures are 400 (`SkillValidationException`), duplicate names 409 (`SkillConflictException`), deleting a skill from a read-only tier 409 (`SkillReadOnlyException`, message `skill is managed outside the organization: <kind>`), and missing skills 404 (`SkillNotFoundException`).

Repository-level checks for the bundled assets: `bun run skills:check` verifies generated widget skill references, and the `check:docs` gate verifies that the tool and skill documentation in `harnesys-system` matches code (`scripts/check-skill-docs.ts`).

## Testing

There is no standalone "lint preview" endpoint. To test a skill:

1. Create it in an organization with **Settings → Skills → New skill** or `skills` `action: "create"`. A lint error surfaces as a toast or tool error; warnings come back in the tool result and in the skill row's **Lint warnings** section.
2. Call **Reload** on the Skills page (or `POST /api/orgs/:orgId/skills/reload`) if you edited files on disk directly. Organization skills are read from disk on every list; source repos are cached for 60 seconds per root.
3. Verify discovery with `skills_list` (`query`, `after`, `limit`) and load the skill plus each referenced file with `load_skill { "name": "...", "file": "references/..." }`.
4. Test behavior in an agent run: under the default `open` policy any visible skill is available through `skills_list`; under `restricted` add the skill name to the agent's `skills` list. To test recommended or forced loading, add the skill to the agent's Skills tab or a mode and check the context message contains `<recommended-skills>` or `<mode>` with the skill metadata/body.
5. To test `disable-model-invocation`, hide a skill and confirm `skills_list` omits it and an unsanctioned `load_skill` returns `NOT_SANCTIONED`; then add it to the agent's recommended skills or a mode and confirm it loads.

For organization skill management, installation, and sharing, continue to [Organization skills](/skills/org/) and [Skill search and install](/skills/marketplace/).
