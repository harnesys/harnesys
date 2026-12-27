---
title: "Presets and templates"
order: 1
description: "Portable agent and board presets: what they capture, where they come from, and how to create, export, and import them."
---

## Agent presets

An agent preset is a portable copy of an agent tree: the root agent, its subagents, their configuration and hooks, plus any custom skills and organization MCP definitions they need. Stored preset kinds are `agent` and `board`; there is no separate team preset.

Preset ids use `<owner>/<slug>` with lowercase letters, digits, and dashes (`^[a-z0-9][a-z0-9-]{0,63}/[a-z0-9][a-z0-9-]{0,63}$`). The owner namespace `harnesys` is reserved for system presets. Origins are:

- `system`: bundled presets seeded from `apps/server/assets/presets/agents/` on host startup. They are immutable (cannot be edited, overwritten, or deleted) and can be duplicated into user presets.
- `user`: presets saved in Studio or imported from a file. Their ids are normally `local/<slug>` or the id of a forked preset.
- `registry`: a reserved origin for a future preset registry. The Presets dialog shows a "Preset registry is coming soon" placeholder for it; sharing works today through export and import.

An agent preset body (`AgentPresetBody`) contains:

- `agent`: name, role, instructions, optional `budgetUsdDaily`, `config`, `hooks`, `skills`, `mcpServers`, `enabledPlugins`, `defaultModeId`, `defaultWorkspaceRef`, `sources` (source name/id, whether shared, read or edit level), `secretNames`, optional `executionProfile`, `departmentName`, `sourceAgentId`, and recursive `subagents`;
- `skills`: bundled skill definitions. Each has a name, description, when-to-use, sidecar metadata, and files (`SKILL.md` required, unique safe relative paths);
- `mcpServers`: referenced organization MCP server definitions (`serverId`, transport, command/args/env or url/headers).

Export skips forbidden eval-lab config keys. Built-in system skills stay referenced by name and are not copied; custom organization skills used by any agent in the tree are bundled. An exported archive is `<slug>.agent-preset.zip` containing `<slug>/preset.json` (manifest kind `harnesys.agent-preset`, format version 1, slug, semver version, metadata) and `<slug>/skills/<name>/...` files. Limits: archive and decompressed size 8 MiB, 64 agents, nesting depth 6, 200 skill files per skill, 512 KiB per skill file, 1000 archive entries.

## Board presets

Board presets capture an issue board's transfer format: columns with entry flag and per-column run caps, board concurrency limit, rules, and references to actors, agents, labels, units, and execution profiles. Export is a JSON document with kind `harnesys.board-preset` and format version 1 (`<slug>.board-preset.json`).

Creating a board from a preset opens the Import board dialog. It maps every referenced actor, agent, label, unit, and execution profile to targets in the current organization; the board is not created until every needed mapping is chosen. Rules that assign a role or agent keep an optional execution profile mapping.

## Preset marketplace

Open the Presets dialog from Settings → Members → **New agent** (filtered to agents) or from **Save as preset** flows. The header has a search box (matches name, description, tags, and role or board counts), an origin filter **All / Mine / System / Registry**, **Import**, and **New from scratch**.

Each card shows name, origin badge, version, author, and tags. Selecting a card opens a detail panel with:

- instructions excerpt, dependencies (granted skills, packaged skills, MCP names, subagent count), capability names, budget `maxSteps`, and graph node/edge count for agents;
- columns, limits, rules, and reference counts for boards;
- actions: **Edit** and **Delete** for user presets, **Duplicate** and **Export** for system/other presets, and **Create agent** or **Create board** as the primary action.

Duplicate forks a preset into a new user preset with id `local/<slug>` and version `1.0.0`. Saving an existing preset bumps the version automatically (patch increment unless a greater explicit version is passed); saving cannot reuse a version that is not greater than the stored one. Import detects zip archives as agent presets and JSON files as board presets; it refuses to overwrite a system preset, refuses a kind conflict, and refuses to install a version older than the stored one. Imported items get origin `user` and `installedFrom: file`.

Saving an agent as a preset (**Save as preset** in the agent dialog footer) first exports the whole current tree through the bundle exporter, then shows a dialog for **Name**, **ID (local/...)**, **Description**, **Tags**, and the root **Instructions**. The dialog previews the role, subagent count, packaged skill count, and MCP definition count. Existing presets edited from the detail panel show the current version and bump it on save.

## Creating from a preset

For an agent preset, **Create agent** opens the normal agent configuration dialog prefilled from the preset body (name, role, instructions, capabilities, budget, modes, hooks, and so on). When you confirm, Studio:

1. calls create-from-preset with the preset id and chosen name; the server imports the bundle transactionally, creating the root agent as `level: "top"` and each nested subagent as `level: "delegate"` with `parentId` set;
2. applies the fields you edited in the dialog (including the final instructions) with an update;
3. saves the capability draft (skills, MCP servers, plugins, hooks, compaction) with a capability update.

Import resolves dependencies against the target organization by id or unique name:

| Dependency | Resolution |
| --- | --- |
| skill | installed copy matches → ready; bundled and missing → installed as an organization skill; bundled but different existing copy → conflict, existing kept |
| source | matching id or unique name; shared sources are attached with their saved read/edit levels; missing → warning and detached |
| mode | local mode or organization mode preset id; missing → warning and falls back to default mode |
| executionProfile | matching id or unique name; missing → warning and inherits the organization default profile |
| department | matching name; missing → warning and no primary unit |
| workspace | folder must be valid on this host and outside protected roots; invalid → warning and thread directory |
| mcp, plugin, secret | reported as dependency status; definitions can be included in the bundle but organization MCP servers, plugins, and secrets must exist on the target |

Hooks with `agent` handlers are remapped to the newly created agent ids when the referenced agent was part of the same bundle; otherwise the hook is dropped with a warning. If import fails partway, created agents and newly installed bundled skills are rolled back.

A failed dependency does not block import unless it is required for validation; the result reports created agents, installed skills, dependency statuses, and warnings. Existing names are made unique automatically (for example `Scout 2`).

From the Subagents pane, **Add from preset** creates a delegate directly under the parent without opening the configuration dialog.

## Customizing after creation

Agents created from a preset are independent copies. Editing the agent afterwards, or editing the preset afterwards, does not affect the other. To produce another copy of a customized agent, save it as a preset (or duplicate its preset) and create from that. Deleting a preset removes it from the library only; agents created from it keep their configuration. Deleting an agent or subagent leaves thread history and project files intact.
