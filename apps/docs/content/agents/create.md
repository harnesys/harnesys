---
title: "Creating and editing agents"
order: 2
description: "The agent configuration dialog, its entry points, validation rules, saving behavior, deletion, and delegation."
---

## Create flow

Studio has no server-side agent drafts or standalone JSON agent editor. One configuration dialog handles both creating and editing; for a new agent it collects a draft in the browser and creates the agent when you submit.

Entry points:

- **Settings → Members → New agent** opens the Presets dialog filtered to agent presets. Pick a preset and choose **Create agent**, or choose **New from scratch** to open the empty configuration dialog.
- **Configure** buttons on an agent, in a thread header, in the agent inspector, or from the Limits table open the same dialog for an existing agent.
- **Add from preset** in a parent agent's Subagents pane creates a delegate immediately without the dialog.

The dialog categories appear in the left navigation: Identity, Capabilities, Access, Execution, Limits, Context, Memory, Graph, Subagents, Hooks, and Modes. For a delegate (`parentId` set), Modes, Hooks, and Subagents are hidden. On the Subagents tab, an unsaved agent shows "Save the agent to add subagents." The Access category includes **Shared sources**, **Tool guards** (ordered allow/deny rules by tool and path glob with examples, reordering and a live denial preview), and **Rules** (durable operation, file, shell and network exceptions).

Creating a new agent from scratch:

1. **Identity.** Name is required; Role defaults to `Operator`; Primary unit and Owner are optional; Instructions default to empty. Avatar style defaults to Initials with the Cyclops mascot selected for later.
2. **Graph.** A new agent starts with the default ReAct graph (`start`, `think`, `act`, `spawn`, `handoff`, `end`). When the graph has model-bearing nodes without a model, the server seeds them from the organization's default model configured in Settings → Integrations → Providers. If no default model is set, the default model was removed, its provider is missing, or the provider is disabled, creation fails with an actionable validation error instead of creating an unmodeled agent.
3. **Budget.** If no budget is supplied, the default is `{ "maxSteps": 50, "policy": "ask" }`. A delegate is forced to `policy: "error"`.
4. **Save.** The dialog validates the form, then the caller sends a create request with the scalar fields, config fields, sources, tools, and plugins, followed by a capability update for skills, MCP servers, plugins, hooks, and compaction.

Server-side create rules:

- The caller needs both `agent.manage` and `desk.write`.
- The trimmed name must be non-empty and unique in the organization (`agent name taken in org`).
- A supplied `departmentId` must exist; the agent actor is added to that unit as a primary member.
- A supplied owner must be an active person actor. If the owner is omitted, the creating person becomes the owner; an agent principal creates without an owner.
- `executionProfileId` must exist; `defaultModeId` must be `default`, null, an agent-local mode in `config.modesJson`, or an organization mode preset id (`unknown defaultModeId`).
- `defaultWorkspaceRef` must be a `source` that exists, a `thread` directory reference, or an absolute `folder` outside protected organization data directories. `inherit` and `worktree` are rejected for an agent default workspace.
- `tools` names are canonicalized; unknown/alias errors are rejected.
- Hooks are validated (see [Agent hooks](/agents/hooks/)).
- Permissions keys must be `tool:<toolName>` or `tool:<toolName>:<action>` mapped to `allow`, `ask`, or `deny`.
- Guard rules (`guards` or config `guardsJson`) are validated: non-empty `tool`, valid globs, `allow`/`deny` decision, unique ids, no `..` path segments, at most 100 rules.
- `config` rejects forbidden eval-lab keys and validates avatars, observability, compaction, `maxConcurrentRuns`, and `fallbackJson` (ordered `{ provider, model }` entries, at most 10).
- A supplied `graphJson` is validated structurally; graphs with validation errors are rejected with an `invalid agent graph` validation error listing the diagnostic codes. Missing node models are seeded from the organization default model, and failure to resolve that model rejects the save.

A preset creation follows the same path through the bundle importer, described in [Presets and templates](/agents/presets/).

## Validation and issues

Problems surface in three layers:

- **Form validation.** The dialog uses a Zod schema. Examples of field errors: `Name required`, `Must be a number`, `Must be a positive number`, `Must be zero or a positive number`, `Subfolder must not start with a slash`, duplicate or reserved mode ids (`id "default" is reserved`, `Duplicate mode id`), and mode instruction length (`Max 6000 characters`). Save is disabled while Name is empty or while the edited graph has validation errors.
- **Server validation.** API errors are shown as a toast ("Could not save agent", "Could not create agent") with the server message. These include validation errors for hooks (`invalid agent hooks` with field paths), mode tools not granted to the agent or not in its allowlist, non-tool permission keys, unknown department/profile/source/mode, duplicate names, and malformed config.
- **Capability issues.** The Tools tab loads the agent capability explanation from the server. If any pack has invalid configuration, `ConfigIssuesBanner` shows **Configuration invalid** with each pack and reason; misconfigured packs cannot be toggled or have tools edited. If the capabilities view fails to load, a **Tools view unavailable** banner disables tool statuses and cleanup with a **Retry** action. In explicit allowlist mode, requested tool names that are unknown or unavailable appear under **Requested tools unavailable** with **Remove unavailable**; they remain requested until removed. New unsaved agents show "Save the agent once to see host, MCP and plugin tools and the status of every tool."

For editing, the server additionally rejects:

- duplicate names (`agent name taken in org`), including names taken by another agent;
- removing the mode that is the agent's local `defaultModeId` without changing `defaultModeId` (`change removes default mode "..."` — `agent_change_set` path);
- invalid or changed agent mode definitions: at most 20 modes, unique ids matching `^[a-z0-9][a-z0-9_-]*$`, name 1–80 chars, description at most 200, instructions at most 6000, at most 128 tools and 64 disabled tools, mode permission format `tool:... → allow|ask|deny` (legacy keys such as `fs.write` are rejected), and mode tools must be within the agent's granted tools and tool allowlist.

## Saving and drafts

Edits stay in the dialog until **Save**. There is no autosave or server draft; **Cancel** discards unsubmitted changes. Saving an existing agent is a single atomic `PATCH` request (`updateAgent`) that sends name, role, instructions, owner, primary unit, default mode, default workspace, execution profile, self-administration, skills, MCP servers, enabled plugins, tools, daily budget, shared sources and levels, hooks, and a merged `config` (`generation`, `fallbackJson`, `toolOutput`, `budgetJson`, `memoryPolicyJson`, `compactionJson`, `graphJson`, `capabilitiesJson` when touched or already authoritative, `permissionsJson`, `guardsJson`, avatar fields, `modesJson`, `maxConcurrentRuns`, `observabilityJson`). The server validates the whole patch and applies it in one transaction, so a validation failure in any field or capability leaves the stored agent unchanged.

On success the store is updated and capability and actor caches are invalidated. The Graph tab is sent only if the graph was touched or the agent is a preset draft; a graph with validation errors blocks Save in the dialog and is also rejected by the server. Opening a subagent from the Subagents pane saves the current agent first, then switches the dialog to the delegate with a **Back to parent** navigation item; saving from that view persists the subagent with the toast "Subagent saved". The **Evaluate** button closes the dialog and opens a new Eval Lab evaluation for the agent.

Changes apply to runs that start after the save; the current run is unaffected. The server has no hidden merge of capability fields: hooks are replaced as a whole array whenever `hooks` is sent.

## Duplicating and deleting

There is no one-click Duplicate agent action. To copy an agent, use **Save as preset** in the dialog footer, then **Create agent** from that preset; the copy is independent. The `agents_create` tool creates new agents and `agents_manage` deletes own delegates; it does not clone existing records.

**Delete** is available in the dialog footer (and the overflow menu on small screens) for saved agents. The confirmation dialog states: "Threads and messages for this agent are deleted from Studio. The project folder on disk stays." Deleting a top-level agent in Studio:

- cancels active runs in the agent's run tree and refuses if a thread run outside that tree is active;
- departs the agent actor, removes its unit memberships, and departs it from assignments;
- removes its owned threads (group threads stay, and auto-reply is reassigned to another active member if needed) and pauses automations tied to deleted threads;
- removes the agent record and marks its actor departed.

Deleting a subagent from the Subagents pane removes it from the parent; "Spawn history on threads is kept." Deletion impact APIs report open assignments, units, threads, active runs, subagents, and escalation steps that reference the agent.

## Export, import, and JSON

The UI does not expose a raw agent JSON import/export dialog. Portable exchange happens through presets:

- **Save as preset** opens the preset save dialog with name, local slug, description, tags, and root instructions; the full agent tree, config, hooks, custom skills, and MCP definitions are packed into the preset body.
- **Export** from the preset detail panel downloads `.agent-preset.zip` for agent presets (manifest `preset.json` plus skill files) or `.board-preset.json` for board presets.
- **Import** in the Presets dialog accepts `.zip` and `.json` files.

The REST API also exposes agent bundle export/import endpoints used by the preset flow. See [Presets and templates](/agents/presets/) for manifest fields, limits, dependency handling, and rollback behavior.

## Delegate agents

A delegate is created from either:

- the parent's Subagents tab with **Add from preset** (the preset root becomes a child with `parentId` set and `level: "delegate"`), or
- the agent tools `agents_create` action `subagent`, which requires exact tool names, forbids the `agents` pack tools (nesting ban), forces `policy: "error"`, and intersects permissions with the caller's grants.

Delegates:

- appear only under their parent in the agent roster and treat other agents' subagents as hidden unless explicitly requested with scope `all`;
- have no own sidebar threads and are run with `agents_spawn` in hidden child threads;
- cannot be handoff targets (`handoff onto a delegate is not allowed`), cannot spawn other agents, and cannot manage modes or agent changes;
- hide Modes, Hooks, and Subagents in their configuration dialog;
- have independent budgets and receive only the tools, sources, and permissions granted to their own record, narrowed by the spawning call where applicable.

See [Subagents and delegation](/agents/subagents/) for spawning, limits, and result handling.
