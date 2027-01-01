---
title: "Modes and mode presets"
order: 12
description: "Per-agent execution modes and organization mode presets: fields, tool and permission overrides, resolution order, and switching."
---

## What a mode is

A mode is a named alternative behavior for an agent: its own instructions, force-loaded skills, tool subset, exposure, and tool policy. Modes do not create separate agents or separate threads; selecting a mode for a run changes the effective definition and capabilities for that run.

There are two kinds of modes:

- **Agent-local modes** stored in the agent's `config.modesJson` (edited in the agent dialog's **Modes** category).
- **Organization mode presets** stored at the organization level (Settings → **Mode presets**), addressed by id and shared by all agents.

The built-in id `default` always means "no mode applied" and is reserved. The server also defines an `ask` mode fallback in shared types (`Ask before changes`) for UI read models; runtime resolution only applies an agent-local mode or an organization preset whose id matches the active binding.

## Mode fields

A mode (and an organization preset) may define:

| Field | Limits and validation | Effect |
| --- | --- | --- |
| `id` | `^[a-z0-9][a-z0-9_-]*$`, max 48, cannot be `default`, unique per agent/preset registry | Addresses the mode |
| `name` | 1–80 characters | UI label, also shown in the `<mode>` context tag |
| `description` | ≤ 200 characters | UI summary |
| `instructions` | ≤ 6000 characters | Rendered as a tagged `<mode>` user context block, not in the system prompt |
| `skills` | array of skill names (mode preset schema max 32; agent mode array unique) | Force-loaded with full skill bodies inside the `<mode>` block |
| `tools` | exact tool names (max 128), or omitted | Strict subset of the agent's tools; when set, tools outside the list are dropped by the mode |
| `packs` | pack assignment map | For org presets: pack overrides enabled only for packs the agent already grants; an un-granted pack causes a fatal capability issue. Agent-local UI does not edit packs directly, though stored mode JSON carries them |
| `disabledTools` | tool names (max 64) | Removes tools from the mode's effective set (`disabledTools` mode override) |
| `exposure`, `exposureDefault` | `direct` or `deferred` per tool / default | Changes direct vs deferred tool exposure in the mode |
| `permissions` | `tool:<toolName>` or `tool:<toolName>:<action>` → `allow \| ask \| deny` | Intersected with the agent's permission map (the stricter gate wins); legacy operation keys are rejected |

Agent-local modes are validated against the agent:

- at most 20 modes; duplicate ids fail (`duplicate mode id`);
- every tool in a mode's `tools` must be granted by the agent's packs and within the agent's tool allowlist, otherwise the save fails with `mode tools are not granted to the agent: ...; add them to the agent first` or `mode tools are not in the agent tools list: ...`;
- removing the agent's local default mode requires changing `defaultModeId` in the same change set (`change removes default mode "..."`).

The Modes pane shows each mode as a row with a **default** chip for the agent default, a **built-in** meta for `default` if present, expand-to-edit, delete, and **Add** / **From preset** (presets not already installed by id). The editor exposes **Make Default** ("Runs when a thread starts without a chosen mode."), **Name**, **Id**, **Description**, **Instructions** with a character counter, **Skills · force-loaded in this mode**, **Tools** (inherit all agent tools or select a strict subset, with source groups and outside-agent tools flagged), and per-mode tool/action policy toggles.

## Permission presets and pack overrides

There is no separate "pack preset" object. A mode or organization mode preset carries permission and capability adjustments together:

- **Permissions.** Mode permissions are merged by intersection with the agent's own `permissions`. An explicit agent `deny` stays denied; a mode can narrow `allow` to `ask` or `deny`; a mode cannot turn an agent `deny` into `allow`.
- **Tools.** Mode `tools` narrows the agent's tool set. A mode can never make an ungranted pack available (`mode "<id>" enables pack "<name>" that the agent does not grant`).
- **Pack overrides for presets.** Organization mode presets can carry `packs` (including shell pack `allowlist`/`blocklist`/`timeout` specs), `disabledTools`, and `exposure`. When an agent runs an organization preset, the preset's shell pack specs are merged with the agent's shell assignment: allowlists union, blocklists union (preset blocklist plus agent blocklist), and the agent's own spec values override the preset's base spec fields. A preset pack assignment is ignored when the agent's shell pack is off.
- **Mode context isolation.** Mode instructions and forced skills travel as a tagged `<mode>` user block so switching modes does not change the cached system prompt prefix. Tool exposure/list changes do affect the tool set digest and cache key; see [Models and context](/agents/context/).

Tool policy gates inside modes follow the same `tool:<name>[:<action>]` format as agent permissions. Full gate semantics live in [Tools and permissions](/tools/permissions/).

## Org mode presets

Organization mode presets are managed under **Settings → Mode presets** ("Permission and pack presets that agents run as in this organization."). The pane lists presets with a **default** chip when `installedByDefault` is set, a summary (description/id, skill and pack counts), and actions:

- **New preset** opens an inline editor: **Install by default**, **Name**, **Id** (regex validated, not `default`, immutable after create), **Description** (0–200), **Instructions** (0–6000), **Skills** checklist, **Tools** grid with **Use all agent tools** to switch to inherit mode, and per-tool action policy toggles.
- **Duplicate** opens a copy with id `<id>-copy` for creation; **Delete** confirms with "Agents keep their installed copies."
- Editing an existing preset allows changing name, description, instructions, skills, tools (null = inherit all agent tools, or an explicit list = strict subset), permissions, and `installedByDefault`. The preset id is locked on edit. The server API also accepts `packs`, `disabledTools`, and `exposure` fields for presets; the current Studio pane does not expose those fields.

`installedByDefault` is stored on the preset and surfaced as the **default** chip and the **Install by default** switch; to use a preset in an agent you still install it from the agent's **From preset** menu (which copies the preset fields into an agent-local mode) or set the agent's `defaultModeId` to the preset id through the API/agent tools. Creating a duplicate or installing copies the preset content; editing or deleting the organization preset later does not rewrite agent-local copies. An agent whose `defaultModeId` points at a deleted organization preset resolves to no mode (built-in default behavior) even though the stale id remains stored until changed.

Agent tools expose `mode_presets` action `create`, `update`, `delete` and `modes_list` to list presets and local modes. Preset changes and agent mode changes made by an agent go through change sets: a self narrowing applies immediately; expansions and cross-agent changes need owner approval; thread mode switches always park for owner approval.

## Per-agent overrides

- **Default mode.** `defaultModeId` selects what new threads use when the thread has no mode binding of its own. Validation accepts `null`, `default`, an agent-local mode id in `config.modesJson`, or an existing organization preset id (`unknown defaultModeId: ...`). In the Modes pane, **Make Default** sets it; removing the default mode clears it.
- **Install copy vs reference.** Using **From preset** appends an agent-local copy of the preset's fields to `modesJson`; the agent then owns and edits that mode independently. Alternatively, setting `defaultModeId` to the preset id references the organization preset directly at runtime (the thread composer's mode selector lists only the agent's local modes plus **Default**, and a thread-run binding can still name an organization preset id through the API or an agent tool).
- **Precedence at runtime.** Active mode binding is the run-specified mode first (for example spawn `modeId`, workflow agent step `modeId` or agent run options), then a thread-bound mode from thread settings, then `defaultModeId`. A local mode with that id wins over an organization preset with the same id. If no binding exists or it is `default`, no mode overrides are applied. If the bound id is neither a local mode nor an existing preset, the run gets no mode (fallback), not a partial mode.
- **Delegates.** Delegate agents hide the Modes category and cannot manage modes; a parent can spawn a delegate with `modeId` when the delegate owns a local mode (or the id resolves for it), and `agents_create` action `subagent` can copy an agent-local mode or org preset into the delegate as its default mode.
- **Tool permissions for agents.** Agent `modes` tool actions:
  - `create` / `update` / `delete` — manage local modes (requires exact tool names from `tools_catalog`; `tools: null` keeps every agent tool, `[]` removes project tools, `permissions: null` clears, `exposure: null` clears; `reason` required). Self narrowing applies at once; expansion or another agent goes through owner approval.
  - `switch` — move the current thread to one of the calling agent's local modes for future runs; always becomes a pending owner approval, parks the run, and the decision starts a new run with the new mode. `modes_list` shows the active mode and the layer that binds it (`thread`, `agent-default`, `none`).
  - `agent_change_set` with `modeId` changes the agent's stored default mode.

See [Agent graph](/agents/graph/) for how spawn and workflow steps interact with modes, and [Tools and permissions](/tools/permissions/) for the gates that mode permissions compose with.
