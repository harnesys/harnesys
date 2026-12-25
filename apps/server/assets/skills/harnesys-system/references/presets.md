# Agent presets — portable archive format

Agent presets are the single source of truth for reusable agents. A preset is the **whole agent** — root instructions, configuration, hooks, subagents, modes, custom skills and MCP definitions — stored in one portable archive format and used identically for system presets, user presets, export/import and the future registry.

## Format

The archive is a ZIP with one top-level folder named after the preset slug:

```
<slug>/
  preset.json
  skills/<skill-name>/SKILL.md
  skills/<skill-name>/...
```

`preset.json` is a `harnesys.agent-preset` manifest (`formatVersion: 1`):

- `slug` — lowercase preset slug, must match the top-level folder.
- `version` — semver.
- `description`, `author`, `tags` — catalog metadata.
- `agent` — full agent tree (`AgentBundleAgent`): name, role, instructions, `config` (graph, budget, capabilities, permissions, modes, color, tools), hooks, skill names, MCP server names, plugins, sources, secrets, execution profile, unit and nested `subagents`.
- `skills` — metadata for the non-built-in skills whose files are stored under `skills/<name>/`.
- `mcpServers` — optional definitions for organization MCP servers referenced by the agent.

Only **user / non-built-in** dependencies are packed into the archive. Built-in system skills (shipped in `apps/server/assets/skills/`) are referenced by name in `agent.skills` and are not copied. Secrets are stored as names only; never store secret values.

## System presets

System presets live as unpacked folders in `apps/server/assets/presets/agents/<slug>/` using the same layout (`preset.json` + optional `skills/`). Exported presets can be unzipped directly into that directory; on boot `systemPresetsSeed` (`apps/server/src/app/infra/presets/system-presets-seed.ts`) upserts them into the machine-level `presets` table with origin `system` and id `harnesys/<slug>`. System rows whose folder disappeared are deleted; user presets are never touched.

System presets ship as folders under `apps/server/assets/presets/agents/` (for example `harnesys/genie` and `harnesys/jarvis`, the adaptive-routing chief-of-staff variant). Add more by adding a preset folder; no separate registration step is needed.

## User presets and UI

- Agent configuration modal → **Save as preset** captures the live agent tree and opens the Save as preset dialog. This is the only preset/bundle action in the agent config modal.
- The Presets modal (`features/preset-marketplace`) lists All / Mine / System / Registry, searches, shows details, and supports:
  - **Import** — upload a `.agent-preset.zip` (or `.board-preset.json` for boards) and save it as a user preset `local/<slug>`;
  - **Export** — download any preset as `<slug>.agent-preset.zip` (`GET /api/presets/:kind/:owner/:name/export`);
  - **Create agent / Create board**, **Edit / Delete** for user presets, **Duplicate**, and **New from scratch**;
  - **Registry** tab — UI placeholder only; publishing and install are not implemented yet.
- `POST /api/presets/import` accepts multipart form data with a `file` field. Exported archives round-trip: archive → import → `local/<slug>` user preset; archive → unzip into `apps/server/assets/presets/agents/` → `harnesys/<slug>` system preset.
- Board presets remain plain JSON (`harnesys.board-preset`) and are not related to the agent archive format.
- Legacy preset envelopes and team presets were removed.

## How presets become agents

- `POST /api/orgs/:orgId/agents/from-preset` (`CreateAgentFromPresetBody`: `presetId`, optional `name`, `parentId`) imports the full preset tree: creates the root and subagents, installs packaged custom skills, remaps sources/profiles/units/workspaces by name, and remaps hooks. Missing non-bundled dependencies are reported as warnings.
- The request carries no model id. Missing `model` fields on graph nodes are seeded from the project/org default model; creation fails with an actionable error when no default is configured.
- `parentId` makes the root a delegate (`level: delegate`); without it the agent is top-level.
- The `agents_create` tool (both `action` values) does not accept a `presetId`.

## Authoring notes

- `preset.json` is validated with `AgentPresetManifestSchema`; every skill listed in `skills` must have files under `skills/<name>/` including `SKILL.md`.
- `instructions` live in `agent.instructions`; declarations may be empty for a blank agent.
- Capabilities are in `agent.config.capabilitiesJson` (with `capabilitiesExplicit: true` when authoritative); tools allowlist in `agent.config.toolsJson`, budget in `agent.config.budgetJson`, graph in `agent.config.graphJson`, modes in `agent.config.modesJson`.
- Prefer editing presets by exporting, editing `preset.json` and skill files, then importing or placing the folder under `apps/server/assets/presets/agents/`.
