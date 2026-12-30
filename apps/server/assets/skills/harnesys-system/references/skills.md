# Skills system — roots, grants, format

## What a skill is

A skill is a directory with a `SKILL.md`: YAML frontmatter plus a Markdown body of instructions, and optional supporting files. The format follows the Agent Skills spec. `parseSkillFile` (`packages/harnesys/src/application/skills/parse-skill-file.ts`) requires:

- `name` — non-empty string.
- `description` — non-empty string.
- `when_to_use` (or `whenToUse`) — optional for legacy installed skills; required when creating a skill through the UI or `skills` with `action: "create"`, and linted for concrete triggers.
- A non-empty Markdown body.

A `SKILL.md` that fails parsing is skipped from discovery. The system prompt contains no skill catalog — only a static discovery hint plus the `skills_list` and `load_skill` tools. `skills_list` returns compact rows (`name`, `id`, `origin`, `description`, `whenToUse`) with keyset pagination (`after`); `load_skill` returns the full body, metadata and supporting-file list on demand.

`disable-model-invocation: true` is supported: the skill is hidden from `skills_list`, and `load_skill` rejects it with `NOT_SANCTIONED` unless it is in the run's sanctioned set (mode forced skills, recommended skills pinned on the agent, or skills explicitly requested on the message). Any non-boolean value is a parse error, not silently ignored.

## Roots and precedence

At run time the skill registry is composed from these roots (`composeSkills` in `apps/server/src/app/infra/plugins/plugin-runtime.adapter.ts`, then `composeRunSkills`):

1. **System** — `~/.harnesys/skills/`, seeded from `apps/server/assets/skills/` at boot (priority 6).
2. **Personal** — `~/.harnesys/orgs/<orgId>/users/<userId>/skills/`, owner-only skills managed with `skills` `scope: "personal"` or `/api/orgs/:orgId/me/skills`, loaded only in runs started by that user (priority 5).
3. **Org** — `~/.harnesys/orgs/<orgId>/skills/`, managed from the Skills settings page or `skills` with `action: "create"`/`"update"`/`"propose_update"` (priority 4); version snapshots live under `~/.harnesys/orgs/<orgId>/skill-history/<name>/`. 
4. **Host** — `~/.agents/skills/`, shared with other agent tools; read-only in the app (priority 3).
5. **Plugins** — skill components contributed by installed plugins, exposed as `plugin:skill` names (priority 2).
6. **Sources** — skill directories discovered in connected repositories: `skills/`, `skills/.curated`, `skills/.experimental`, `skills/.system`, `.agents/skills`, `.claude/skills` (priority 1). Gated by the org setting `skillsSourceAutoLoad` (default `true`); with it off, source skills still appear on the Skills page but are not part of the run registry.

Duplicate names resolve by fixed priority: `system > personal > org > host > plugin > source`. A request like `my-skill` also matches a single qualified `...:my-skill` name; several matches fail with `AMBIGUOUS_SKILL`. Runtime load tools report `NOT_FOUND`, `NOT_SANCTIONED` and `SOURCE_NOT_CONNECTED`; `load_skill` returns a `version` hash on every load but does not pin or reject changed versions mid-run.

System seeding compares the installed directory hash with the bundled one and overwrites a changed or outdated installed copy from the bundle automatically on boot, so system skill updates land on restart without manual action. New or missing bundled skills are copied and skills no longer bundled are removed. A copy edited while the server runs shows "Reset to bundled" (which restores the bundle immediately). Create an org skill instead of editing system skills in place.

## Availability, recommended skills and flags

- With org policy `open` (default), every org-visible skill is available to every agent through `skills_list` / `load_skill` without per-agent grants; the prompt stays static and discovery is a live tool call.
- Org policy `restricted` keeps per-agent skill allowlists for compliance; `skillsEnabled: false` is the org-level kill switch and removes the skills tools entirely.
- An agent's `skills: string[]` is the **recommended / pinned** list: it injects a compact manifest into the run transcript and adds those names to the sanctioned set; it is not an access grant. Mode skills are force-loaded with full bodies in the mode directive.
- Tool-granted skills bypass filesystem allowlists: the web tools ship `browser`, the dashboard tools ship `dashboards-widget-authoring` (a pointer that expects the filesystem skill `widget-creator` as well).
- Referencing a nonexistent skill does not fail agent creation; it simply never loads. Confirm the name on the Skills page.
- `load_skill` input is `{ name }` to get metadata, instructions and the supporting-file list, or `{ name, file }` to read one file validated against that list. There is no separate `load_skill_file` tool.

## Bundled skills

14 ship in `apps/server/assets/skills/`: `agent-creator`, `addon-creator`, `automations`, `board-playbook`, `content-guard`, `eval-playbook`, `find-skills`, `harnesys-system`, `issue-ops`, `org-admin`, `personal-setup`, `widget-creator`, `workflow-authoring`, `workspace-ops`.

| Skill | Use |
|---|---|
| `agent-creator` | Graphs, tool grants, budgets, HITL and agent-authoring traps before `agents_create` (action `agent` or `subagent`). |
| `workspace-ops` | Workspace-level operations: agent catalog, tool grants, skills, memory, delegation. |
| `issue-ops` | Board dispatch cycle, rules, issue workflow recipes. |
| `board-playbook` | Board statuses, rule triggers/conditions/actions, flow edges, verdicts, escalations, run cap and verification checklist. |
| `eval-playbook` | Eval Lab presets, suites, variants, experiments, comparison, verdict and promotion workflows. |
| `org-admin` | Root-level org configuration: units, leads, primary units, owners, board units, member access, escalation policy. |
| `automations` | Trigger config fields, pre/post script gates and the action table. |
| `content-guard` | Content guard policy fields, seams, scoped overrides, rules/rubric, findings/releases, recipes and verification. |
| `widget-creator` | Dashboard WidgetDoc contract, catalog, recipes, validation. |
| `workflow-authoring` | WorkflowSpec contract (including System One `decision` nodes), node/handle reference, patterns, bundled templates, validation and run-control fixes for the `workflow_*` tools. |
| `addon-creator` | Authoring an add-on package. |
| `find-skills` | Finding and installing skills from known sources. |
| `personal-setup` | Evidence-first owner interview and compact context documents (`context/` files) with verification and hygiene. |
| `harnesys-system` | This manual. |

`agent-creator` is the style reference for writing a new skill.

## Authoring and installing

An org skill lives at `~/.harnesys/orgs/<orgId>/skills/<name>/SKILL.md` (plus `references/`, plus an optional `.harnesys-skill.json` sidecar recording the install URL).

- `name`: kebab-case matching `^[a-z0-9][a-z0-9-]*$`; for skills created through the API the directory name is the skill name.
- `description` and required `when_to_use`: what it does and concrete triggers — these fields drive discovery matching in `skills_list`; lint warns on vague or missing triggers.
- Body: imperative instructions, checklists, exact tool names. Keep references one level deep.
- Guidance placement: a tool description states only that tool's contract (inputs, outputs, errors). Pack-wide workflow rules, decision tables and recipes belong in the owning skill (for example `issue-ops`, `automations`, `agent-creator`), referenced from the tool description and from a short static pack guidance line in the system prompt. Static pack guidance is injected into the system prompt (pack `instructions`); tail notes (`notes`) carry only dynamic per-step state. Keep tool descriptions within ~600 tokens and move the rest to the skill.
- Create through the Skills page (name, description, when-to-use, instructions) or the `skills` tool with `action: "create"`.
- Install from git through the `skills` tool with `action: "install"` or the page's install dialog (discover → install → update); the sidecar drives the "Update" action.
- The Skills page reload button (`POST /orgs/:orgId/skills/reload`) re-scans roots without a server restart.

## Porting foreign skills

Ecosystem skills written for other harnesses reference foreign tool names. Rewrite them before installing: `Read`→`read_file`, `Write`→`write_file`, `Edit`→`edit_file`, `Glob`→`glob`, `Grep`→`grep`, `LS`→`list_dir`, `Bash`→`shell`, `WebFetch`→`fetch`. `TodoWrite`, `WebSearch`, `NotebookEdit`, `Task` and similar have no Harnesys equivalent. `disable-model-invocation` is honored (see above); other harness-specific frontmatter fields are ignored.
