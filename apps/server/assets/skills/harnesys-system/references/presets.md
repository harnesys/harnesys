# Presets — bundled agent catalog

Bundled agent presets live in `apps/server/assets/presets/agents/<name>/{config.json, instructions.md}`. On every boot `systemPresetsSeed` (`apps/server/src/app/infra/presets/system-presets-seed.ts`) reads them into the machine-level `presets` table in `machine.db` with origin `system`, id `harnesys/<dirname>`, version `1.0.0`. System rows are upserted on each boot, and a system row whose bundle directory disappeared is deleted. User-origin presets are never touched. Legacy single-file presets in `~/.harnesys/presets/agents/*.json` are imported once as `local/<stem>` and marked with `~/.harnesys/presets/.legacy-agents-imported`.

## Agent presets (9)

| Preset id | Name / role | Tool groups | Skills | Budget | Purpose |
|---|---|---|---|---|---|
| `harnesys/genie` | Genie / chief-of-staff | files, shell, web, skills, issues, manager, lsp, mcp, plan, agents, threads, semantic-memory, knowledge-memory, pin-memory, core, automations | agent-creator, workspace-ops, find-skills, harnesys-system, addon-creator, widget-creator, automations | 400 steps / 1h / ask | The owner's right hand: configures the workspace, grows the team, plans work. Widest grants. |
| `harnesys/coder` | Coder / coder | files, shell (command blocklist), issues, lsp, plan, pin-memory, core, agents (`ownDelegatesOnly`, `agents_handoff` and `agents_create` disabled) | issue-ops, addon-creator | 300 steps / 45m / ask | Implementation work tracked through issues. |
| `harnesys/reviewer` | Reviewer / reviewer | files, shell (command blocklist), issues, core | issue-ops | 120 steps / 20m / ask | Code review against issue criteria. |
| `harnesys/tester` | Tester / tester | files, shell (command blocklist), plan, core | — | 150 steps / 30m / ask | Writes and runs the checks a change needs. |
| `harnesys/researcher` | Researcher / researcher | files, web, plan, agents, threads, knowledge-memory, semantic-memory, pin-memory, core | agent-creator | 250 steps / 1h / ask | Deep dives with sources; can spawn read-only subagents. |
| `harnesys/planner` | Planner / planner | files, plan, threads, core | — | 80 steps / 20m / ask | Decomposes tasks into plans. |
| `harnesys/writer` | Writer / writer | files, web, core | — | 150 steps / 30m / ask | Prose and docs; web search for sources. |
| `harnesys/general` | General / helper | files, shell (command blocklist), plan, core | — | 100 steps / 15m / error | Flexible subagent for bounded tasks. |
| `harnesys/explorer` | Explorer / scout | files, core | — | 60 steps / 10m / error | Read-only scout: search and report, no shell. |

`explorer` and `general` run with `policy: "error"` and are the usual spawn targets; all other presets use `ask`, so an exhausted run parks for the owner.

**No dead group names ship today:** the bundled Genie config lists 16 tool groups, all registered (see `genie/config.json`). The host registers 23 groups (`apps/server/src/app/domain/runtime/org-pack-list.ts`); scheduling and webhooks are not among them — they are add-on capabilities surfaced through the `automation_*` tools, not core group names. An unregistered group name in any agent config grants no tools and only logs a capability warning at run start; do not invent group names in `capabilities`.

## How presets become agents

- The WebUI creates an agent from a preset through `POST /api/orgs/:orgId/agents/from-preset` (`CreateAgentFromPresetBody`: `presetId`, optional `name`, `parentId`). The Agents section `+` button opens the preset marketplace; the onboarding "Agents" step pre-selects `harnesys/genie`.
- The request carries no model id. Missing `model` fields on preset graph nodes are seeded from the project default model (`Project Settings → Models`); creation fails with an actionable error when no default is configured.
- `parentId` makes the result a delegate (`level: delegate`); without it the agent is top-level.
- The `agents_create` tool does **not** accept a `presetId`. An agent that wants preset-shaped agents must either create them field by field or ask the owner to use the marketplace.
- Team presets are created with `POST /api/orgs/:orgId/teams` (`presetId`, optional `name`) and return the created agents plus a board. Every model node is seeded from the project default model. `apps/server/assets/presets/teams/` does not exist, so no team presets ship today; the compose-team dialog works from imported or user presets.
- Coder, reviewer and Genie are guarded by `role-preset-contract.spec.ts`: their tool groups, permissions and budget are asserted, so change them through the preset files rather than ad-hoc agent patches.

## Portable agent bundles

Agent config dialog → **Export bundle** downloads a `harnesys.agent-bundle` JSON (`GET /api/orgs/:orgId/agents/:agentId/bundle`). Unlike a library preset, the bundle carries the live agent tree and every portable field:

- full `AgentRecord.config` (graph, budget, generation, tool output, compaction, memory policy, local modes, exposure, permissions, capabilities, tools), hooks, skills, MCP server names, plugins, secret names, default mode, default workspace;
- every direct and nested subagent under `parentId`, with hooks remapped on import;
- embedded copies of referenced organization skills (all files + sidecar), plus org MCP server definitions for referenced servers;
- source, execution profile, primary unit and workspace references by name, so the importing instance can rematch them.

`POST /api/orgs/:orgId/agent-bundles/analyze` returns a dependency report without writing anything: each `skill`, `mcp`, `plugin`, `secret`, `source`, `mode`, `executionProfile`, `department`, and `workspace` entry has `status` (`ready` | `bundled` | `missing` | `conflict`) and a machine-readable `action`. Missing skills offer registry search and install with explicit user approval; bundled org skills install automatically on import; missing non-bundled skills, MCP servers, plugins, vault entries, sources, modes and profiles are highlighted for the owner. MCP definitions carried in the bundle can be added from the import dialog with one click after review — literal env/header values are flagged as sensitive.

`POST /api/orgs/:orgId/agent-bundles/import` creates the root agent and its subagent tree, installs bundled skills (unless `options.installBundledSkills` is false), remaps source/profile/department/workspace references by name, clears unresolved org-specific references with warnings, and rolls back created agents and skills if anything fails. The marketplace Import button accepts both `.preset.json` envelopes and `.agent.json` bundles, detected by `kind`.

## Authoring notes (checked against code)

- `instructions` must be a non-empty string; empty or whitespace-only fails validation.
- The `capabilities` key in preset config is owner configuration: it selects the tool groups the owner grants when the preset is instantiated. Agents created through tools take exact `tools` names instead (the catalog is `references/tools.md`).
- `skills` must name skills that exist in the registry at creation time; missing names are not created and simply never load.
- `budget` omitted → host default `{ maxSteps: 50, policy: "ask" }` for a default ReAct graph.
- A preset may carry its own `graph`, `permissions`, `toolOutput`, `color`, `mcpServers`; `description` and `tags` are accepted extras used only for catalog display.
- Folder layout: `config.json` holds every body field except `instructions`; `instructions.md` holds the prompt; the loader stitches them before validation.
