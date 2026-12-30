---
title: "Skills overview"
order: 0
description: "What skills are, where they come from, how they are merged and discovered by agents, and how skills differ from tools."
---

## What a skill is

A skill is a directory containing a `SKILL.md` file: YAML frontmatter plus a non-empty Markdown body of instructions, and optionally supporting files under that directory. Skills are context, not executable code. When an agent loads a skill, the instructions and metadata enter its context; nothing runs automatically.

The parsed document (`SkillDocument`) carries:

| Field | Meaning |
| --- | --- |
| `name` | Skill id; unique across the merged catalog per tier priority. |
| `description` | One-line summary shown in lists and injected into the recommended-skills context. |
| `whenToUse` | Optional trigger guidance (`when_to_use` or `whenToUse` in frontmatter) describing situations or keywords that match the skill. |
| `disableModelInvocation` | Optional boolean; when true the skill is hidden from `skills_list` and rejected by `load_skill` unless sanctioned for the run. |
| `instructions` | Trimmed Markdown body. |
| `files` | Sorted list of supporting file paths (excluding `SKILL.md`, dotfiles, and symlinks), capped at 200 entries. |

The exact file format, frontmatter rules, lint checks, and limits are on [Authoring skills](/skills/authoring/). On creation the body is stored in `SKILL.md`; supporting files are read on demand through `load_skill` with `{ name, file }`, which only accepts paths listed in `files`.

## Skill scopes

Skills come from six origin tiers. The Skills settings page header describes them as "Personal, organization, system, host, plugin and source skills, in load priority"; the rendered page sections are **Personal**, **Organization**, **Sources** (with the source auto-load and policy controls), **System**, **Host**, and **Plugins**. The resolver uses a fixed numeric priority where **higher wins** on a duplicate name:

| Tier | Origin kind | Priority | Location | Writable in the app |
| --- | --- | --- | --- | --- |
| System | `system` | 6 | `<HARNESYS_HOME>/skills/<name>/SKILL.md`, seeded from `apps/server/assets/skills` at every server start (changed or outdated copies are overwritten automatically from the bundle) | No; seeded/reset from bundles |
| Personal | `personal` | 5 | `<HARNESYS_HOME>/orgs/<orgId>/users/<userId>/skills/<name>/SKILL.md` | Yes, only for the signed-in owner: `skills` with `scope: "personal"`, or `/api/orgs/:orgId/me/skills` |
| Organization | `org` | 4 | `<HARNESYS_HOME>/orgs/<orgId>/skills/<name>/SKILL.md` | Yes: create, install from git, update, delete |
| Host | `host` | 3 | `~/.agents/skills/<name>/SKILL.md` on the server host | No, read-only |
| Plugin | `plugin` | 2 | Skill components contributed by installed plugins, exposed as `<plugin>:<skill>` names | No, managed by plugins/add-ons |
| Source | `source` | 1 | `SKILL.md` files discovered in repositories attached to the organization | No, edit files in the repository |

Duplicate names collapse to one entry: `system > personal > org > host > plugin > source`. Within a single origin the catalog lists one entry per skill name. The Skills page lists the winning entry for each name. Personal skills are loaded only in runs started by their owner (`startedByUserId` from the run attribution) and are never listed to teammates; a run without a signed-in starter gets no personal tier. Proposals and version history exist for organization skills only; personal skills are updated directly.

Organization policy layers on top of the catalog (Settings → Skills):

| Setting | Default | Effect |
| --- | --- | --- |
| `skillsEnabled` | `true` | Organization kill switch (`Skills tools enabled (org kill switch)`). When off, the skills tools and skill context are not provided to agents. |
| `skillsPolicy` | `open` | `open` (`open (all org-visible)`): every visible skill is loadable by every agent; the agent's `skills` list is only recommended/sanctioned. `restricted` (`restricted (per-agent allowlists)`): a run's filesystem skill registry is filtered to the agent's `skills` list (plus plugin skills). |
| `skillsSourceAutoLoad` | `true` | Controls whether source skills enter the run registry. When off, source skills are listed on the Skills page with a **not loadable** chip. |

See [Organization skills](/skills/org/), [Host skills](/skills/hosts/), [Project and source skills](/skills/project/), and [Add-ons](/integrations/addons/) for where those skills come from.

## How agents discover skills

When skills are enabled, each run receives the core skills tools as host core services (grouped under the `core` pack source):

- `skills_list` — lists skills as compact entries `{ name, id, origin, description, whenToUse }` sorted by name, with keyset pagination (`after`, default page 20, max 100) and a `query` filter over name, description, and when-to-use. Skills with `disable-model-invocation: true` are hidden. Returns `{ skills, total, nextAfter? }`; registry failures return `{ error: true, code: "SKILLS_UNAVAILABLE", message }`.
- `load_skill` (with the `Skill` alias) — takes `{ name, file? }`. Without `file`, reloads the registry, resolves the name, and returns `{ name, description, whenToUse?, origin, version, instructions, files }`, where `version` is a short SHA-256 hash of the document and file list. With `file`, returns `{ file, content, version }` for a file listed in the manifest; an unlisted path returns `NOT_FOUND` with the available file list. The tool is exempt from tool-output clipping so full bodies survive.

The system prompt contains no skill catalog. It carries a static hint when skills are enabled: "Skills may exist for your task; if unsure, call skills_list before starting." Agents discover individual skills by calling `skills_list` and then `load_skill`.

Other ways skills enter a run:

- **Recommended skills (`agent.skills`)**: the agent's Capabilities → Skills switches (and the inspector's "Recommended skills") store names in `agent.skills`. These are reminders only, not an access grant under the `open` policy. Each recommendable skill is loaded at context build time into a `<recommended-skills>` context message containing metadata and file paths but not the body ("When a task matches a skill's description or when-to-use, call load_skill with its id before starting the task."). They are also added to the run's sanctioned set for `disable-model-invocation`.
- **Mode skills**: skills selected on an active mode are force-loaded with full bodies inside the `<mode>` directive context message and marked sanctioned. Other mode skills are listed in the inspector as "Skills · force-loaded in this mode".
- **Requested skills**: the message composer can attach skills from the **Skills** button next to **Prompts** or with `/skills` (`POST` thread requests carry `skills`). The request validates that each name is in the agent's effective catalog and `loadable`, then prepends a `<requested-skills names="...">` block to the user message ("Load each listed skill with the load_skill tool before answering.") and adds the names to `requestedSkills` and the sanctioned set.
- **Tool-granted kit skills**: some tool packs ship pointer skills (`browser`, `dashboards-widget-authoring`) that appear as plugin/pack skills alongside filesystem skills; see [Capabilities](/agents/capabilities/) and the pack documentation.

Name resolution in `load_skill` accepts an exact full name or a unique `<prefix>:<name>` suffix. Multiple matches return `AMBIGUOUS_SKILL`; no match returns `NOT_FOUND` (or `SOURCE_NOT_CONNECTED` when the missing skill belongs to a disconnected source). Plugin-supplied skills always use `<plugin>:<skill>` ids. A `disable-model-invocation` skill requested by the model returns `NOT_SANCTIONED` unless its name (or a matching short name) is in the run's sanctioned set (`modeSkills`, `skills`, `requestedSkills`).

Live updates: `skills_list` and `load_skill` call `registry.reload()` before reading, and the Skills page **Reload** button (`POST /api/orgs/:orgId/skills/reload`) invalidates the tier cache and plugin skills cache. Runtime capabilities also refresh between steps, so the registry and org skill settings can change mid-run and take effect without restarting.

## Skill search

There are two distinct "search" surfaces:

- **Agent-side skill discovery** uses `skills_list` (filters over the local merged registry) and `load_skill` (loads one skill and its files). The `skills` management tool has `action: "list"` for a tier-filtered, paginated list of visible skills across personal, org, system, host, source, and plugin origins, `action: "get"` for one skill's full text and files, `action: "history"` for versions and proposal decisions, `action: "create"`/`"update"` for organization skills (versions saved) or personal skills with `scope: "personal"`, `action: "propose_update"` to draft a reviewed update, `action: "delete"`, `action: "install"`, and `action: "search"` to query the public `skills.sh` registry. See [Skill search and install](/skills/marketplace/).
- **Owner-side discovery** is the Skills settings page: sections list all skills with description, when-to-use, path, install source, and lint warnings, plus a **Personal** section showing only the caller's personal skills with create/edit/delete controls; **Install** searches the public registry or scans a git repository, and **New skill** creates an organization skill through the shared skill editor.

## Skills vs tools

| | Skill | Tool |
| --- | --- | --- |
| What it is | Markdown instructions plus metadata and optional reference files. | Callable function with JSON Schema input, side effects, permission gates, and output. |
| How it enters a run | Listed via `skills_list`, loaded via `load_skill`; recommended skills appear as metadata context; mode skills are injected in full. | Registered on the agent by its `tools` allowlist/packs and exposed to the model, or deferred and loaded with `load_tools`. |
| Access control | Organization settings (`skillsEnabled`, `skillsPolicy`), agent `skills` grant under restricted policy, mode/requested skills for sanctions. | Agent tool grants, pack enablement, permissions, sandbox, and tool approval gates. |
| Does it grant access? | No. Loading a skill never adds tools or permissions; instructions may tell the model how to use tools it already has. | Tools perform actions; they do not load skill instructions. |
| Loading cost | Skill bodies enter context only when `load_skill` is called or a mode/recommended directive loads them; supporting files are fetched one at a time. | Tool schemas are part of the request when direct; deferred tools only load on demand. |

For the tool side, see [Tools overview](/tools/), [Tool permissions](/tools/permissions/), and [Deferred tools](/tools/deferred/). Organization and source skill management is on [Organization skills](/skills/org/) and [Project and source skills](/skills/project/); the built-in set is on [Built-in skills](/skills/builtin/).
