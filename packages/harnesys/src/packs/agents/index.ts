import { definePack, type PackToolMeta } from '../../domain/pack.ts';
import type { AgentsCatalogPort } from '../../ports/agents-catalog.ts';
import { createAgentChangeTools } from './agent-change-tools.ts';
import { createAgentLifecycleTools } from './create-agent-lifecycle-tools.ts';
import { createAgentModeTools } from './create-agent-mode-tools.ts';
import { createAgentsHandoffTool } from './create-agents-handoff-tool.ts';
import { createAgentsTools } from './create-agents-tools.ts';
import { createModePresetTools } from './create-mode-preset-tools.ts';
import { createAgentsRunControlTools } from './run-control-tools.ts';
import { SPAWN_TOOL_DESCRIPTION } from './spawn-agents-tool.ts';
import { createWorkspaceTools } from './workspace-tools.ts';
export interface AgentsCapabilityPorts {
  agents: AgentsCatalogPort;
}
export interface AgentsPackSpec {
  ownDelegatesOnly?: boolean;
}

const UPDATE_META_DESCRIPTION =
  'Patch name/role/instructions, the graph default-node model, status, model and permissions of an agent (scope: whole org by default, own delegates only when the owner set ownDelegatesOnly). Host runtime only: placed/fleet runs return an actionable error instead of writing. Capability fields (tools, budget, skills, defaultModeId, mcpServers, enabledPlugins, sharedSourcePaths, sourceLevels, secretNames) are managed through agent_change_set and are rejected here with a pointer; self changes need self-administration enabled in your own settings and another agent needs its owner approval, and the change-set records the expansion gate and diff. parentId and budgetUsdDaily are owner-only here: change them in the project UI. permissions replaces the stored op → allow|ask|deny map and always asks the user for approval; passing it inside config fails. graph/modes and their *Json keys are owner-only config escapes and are rejected here. Ownership is not changed here; use org_agent_owner_set with an active person actorId. Returns { agentId }. agentId accepts an exact id, a unique id prefix (8+ chars), or a name.';

const TOOLS_CATALOG_META_DESCRIPTION =
  'The exact tool names to pass as tools on agents_create / agents_create_subagent, or through agent_change_set changes.tools when changing an existing agent (self changes need self-administration enabled in your own settings). scope "deployment" (default) is the platform view of what this deployment wires up plus the core service tools; scope "agent" is one agent\'s configured default-mode grants snapshot from the same source as agents_get (agentId defaults to you) — rows { name, exposure, state, source, gate, group? } plus verification, not your current run: the run\'s loadable set comes from load_tools. Default { tools: [names] }; detail: true returns rows. Filters: query, exposure (direct|deferred|none|all), state, source, group. Paginated: { count, total, offset, nextOffset?, note? }; limit default 100, max 500. An unknown name on create or agent_change_set fails with the nearest matches. Prefer 2-5 names per agent — unused tools cost tokens every step.';

const CHANGE_META_TOOLS: PackToolMeta[] = [
  {
    name: 'agents_get',
    description:
      'Read one agent as the self-administration model sees it: budget, permissions, skills, tools, modeId/mode, local modes, sharedSourcePaths + path-keyed sourceLevels, exposure {default, direct, deferred}, grants [{name, exposure, gate, source, state}] where exposure is null unless the tool is granted, and verification {unverifiedTools, deadRefs}. agentId accepts an exact id, a unique id prefix (8+ chars), or a name and defaults to the caller. Optional sections (identity, instructions, budget, permissions, skills, tools, modes, exposure, sources, grants, verification) returns only those fields; grant filters grantsQuery/grantsState/grantsExposure/grantsSource/grantsGroup, grantsSort (name|state|source|exposure|gate), grantsLimit (1..500, default 100) and grantsOffset page grants with grantsTotal/grantsCount/grantsOffset/grantsLimit/grantsNextOffset?. Use it before and after agent_change_set.',
  },
  {
    name: 'agent_change_set',
    description:
      'Request a capability change on an agent as one recorded change-set: tools, exposure, budget, skills, permissions, modeId, modes, mcpServers, enabledPlugins, sharedSourcePaths, sourceLevels, secretNames. modes replaces agent-local modes {id, name, description?, instructions?, skills?, tools?, permissions?, exposure?, exposureDefault?} (null clears); removing the default local mode needs modeId: null or another mode. Source grants use absolute source roots resolved on the run host; capabilityDelta and diff render paths. Self changes require self-administration enabled in your own settings; another agent is always allowed and needs its owner approval. A self change that only narrows capability is written to the stored config at once, and an exact undo of your own most recent self-applied change likewise without approval; anything else that expands, or any change to another agent, becomes a pending owner approval with the full diff. Nothing affects the current run: applied changes take effect from the next run, approved ones from the next run after approval. reason is required (1..1000 chars). Returns {changeId, status, effectiveFrom: next-run|after-approval, note, capabilityDelta, diff, approvalId?, expiresAt?}. Read agents_get before and after.',
  },
  {
    name: 'agent_change_revert',
    description:
      'Revert an applied update change to your own agent, restoring the exact before state recorded in the change; refuses with AGENT_CHANGE_CONFLICT when the agent changed since, and delete changes are not revertible. Changes to another agent can only be reverted by the owner. Returns {restored: true, diff}.',
  },
];

const PACK_DESCRIPTION =
  'Agent catalog: agents_list / agents_get / agents_create / agents_create_subagent / agents_spawn / agents_handoff / agents_update / agent_change_set / agent_change_revert / agents_delete / modes_list / modes_create / modes_update / modes_delete / modes_switch / mode_presets_create / mode_presets_update / mode_presets_delete / workspace_switch. Self changes need self-administration enabled in your own settings; changes to another agent or a thread move need owner approval.';

const basePack = definePack<AgentsCapabilityPorts, AgentsPackSpec>({
  name: 'agents',
  version: '1.0.0',
  description: PACK_DESCRIPTION,
  icon: 'agents',
  specSchema: {
    type: 'object',
    properties: {
      ownDelegatesOnly: {
        type: 'boolean',
        description:
          'Limit agents_update to delegates created by the calling agent (delete is always own-delegates-only).',
      },
    },
    additionalProperties: false,
  },
  meta: {
    tools: [
      {
        name: 'tools_catalog',
        description: TOOLS_CATALOG_META_DESCRIPTION,
      },
      {
        name: 'agents_list',
        description:
          "List agents available to the caller, split into { agents: top-level org agents, subagents: the caller's own subagents, otherSubagents? }. Rows carry id, name, role, tools, model (graph default node) {provider, model, effort?}, budget, level top|delegate|plugin, parent?. Subagents of other agents are hidden by default; optional scope: org (top-level only), subagents (own only) or all (explicit opt-in that adds other agents' subagents under otherSubagents). Optional role/name filters; role is not unique. instructions are omitted by default — a role/name filter that isolates a single agent, or verbose: true, returns them in full. tools is the exact allowlist of tool names the agent can call. Prefer reuse via agents_list before agents_create. Spawned children are one-shot with no interactive user: judge fit by tools/model before agents_spawn.",
      },
      {
        name: 'agents_create',
        description:
          'Create an agent in this project. Host runtime only: placed/fleet runs return an actionable error instead of writing. tools is REQUIRED: exact tool names from tools_catalog, prefer 2-5; the host resolves every name to what grants it and enables core for top-level agents. Returns { id, name, role, instructions, parentId, ownerActorId, owner?, ownerWarning, tools, unverifiedTools?, model? (graph default node) {provider, model, effort?}, budget?, permissions? }. The agent inherits the caller owner; check ownerWarning and fix a missing or unusable owner with org_agent_owner_set. Unknown tools fail with nearest matches. tools: [] means no project tools (core services stay exempt). Before creating, load_skill("agent-creator") for graphs, budget, and HITL. Omit graph to let the host build a default ReAct graph; when budget is omitted the host stores { maxSteps: 50, policy: "ask" }. budget.policy is ask|error; budget also accepts warnAtSteps/closeOnExhaustion/extendDefaultPct and rejects unknown fields. Call agents_list first to reuse an existing agent when possible.',
      },
      {
        name: 'agents_create_subagent',
        description:
          'Create a one-shot delegate under the calling agent. Host runtime only: placed/fleet runs return an actionable error instead of writing. tools is REQUIRED: exact tool names from tools_catalog, prefer 2-5; names are resolved by the same rules as agents_create, and core is not auto-added for delegates. modeId copies an agent-local mode or org preset into the delegate and sets it as the default mode. Returns { id, name, role, instructions, parentId, ownerActorId, owner?, ownerWarning, tools, unverifiedTools?, model? (graph default node) {provider, model, effort?}, budget?, permissions? }. The delegate inherits the caller owner; check ownerWarning and fix a missing or unusable owner with org_agent_owner_set. Pass model {provider, model, effort?} to seed missing graph nodes; omit it to use the project default. The delegate is a spawn target, cannot ask the user, and cannot use the agents pack/group (nesting ban): agents_*, modes_*, mode_presets_*, tools_catalog and agent_change_* are unavailable to delegates; use agents_create for a standalone project agent.',
      },
      {
        name: 'agents_spawn',
        description: SPAWN_TOOL_DESCRIPTION,
      },
      {
        name: 'modes_list',
        description:
          'List org mode presets and the local modes of one agent (agentId defaults to you): instructions, skills, exposure overrides/default, permissions, and the exact tools allowlist. active: { modeId, source } is the mode your current run gets and the layer that binds it (thread | agent-default | none; omitted when the host cannot read the thread binding). Read this before mode writes.',
      },
      {
        name: 'modes_create',
        description:
          'Create a local execution mode on an agent from exact tool names (not packs). Optional exposure maps exact tool names to direct|deferred and exposureDefault sets the mode default exposure. A self narrowing is written to the stored config at once and takes effect from the next run; another agent or an expansion becomes a pending owner approval.',
      },
      {
        name: 'modes_update',
        description:
          'Update a local execution mode by id; only passed fields change, omitted exposure/exposureDefault are preserved. tools null inherits every agent tool, tools [] removes all project tools, permissions null clears gates, exposure null clears overrides, exposureDefault null clears the default exposure. Another agent becomes a pending owner approval.',
      },
      {
        name: 'modes_delete',
        description:
          'Delete a local execution mode from an agent; a default pointing at it falls back to the built-in default. Another agent becomes a pending owner approval.',
      },
      {
        name: 'modes_switch',
        description:
          'Switch this thread to another local mode of the calling agent for future runs. Always a pending owner approval: the run parks, and the decision starts a new run in the new mode.',
      },
      {
        name: 'mode_presets_create',
        description:
          'Create an org mode preset from exact tool names (not packs) with optional per-tool exposure overrides (exposureDefault is agent-local only), recorded in the org audit; installing it into an agent is a separate change.',
      },
      {
        name: 'mode_presets_update',
        description:
          'Update an org mode preset by id (including exposure overrides), recorded in the org audit; built-in presets only accept installedByDefault.',
      },
      {
        name: 'mode_presets_delete',
        description:
          'Delete an org mode preset by id, recorded in the org audit; built-in presets cannot be deleted.',
      },
      {
        name: 'agents_status',
        description:
          'One-shot diagnostic snapshot of background subagents: no spawnId = board (counts + one row per child), spawnId = one child detail (tail/error/effects), output: true adds its final output once settled; not a wait API, repeated polls of an unchanged running target return poll_loop_denied.',
      },
      {
        name: 'agents_send',
        description:
          'Steer a running background subagent with a text message applied at its next safe point.',
      },
      {
        name: 'agents_stop',
        description: 'Stop a running background subagent.',
      },
      {
        name: 'agents_handoff',
        description:
          'Pass this thread to another agent (current speaker changes, origin stays). The graph then runs control:handoff. agentId from agents_list or agents_create. This is not the tool name control:handoff. Top-level agents only; delegates must be run via agents_spawn.',
      },
      {
        name: 'agents_update',
        description: UPDATE_META_DESCRIPTION,
      },
      {
        name: 'agents_delete',
        description:
          'Remove your own delegate that is not running anywhere; project UI manages top-level agents. Host runtime only: placed/fleet runs return an actionable error instead of writing. Refuses an agent with an active run (stop it in its thread first). Returns { removed, name }. agentId accepts an exact id, a unique id prefix (8+ chars), or a name.',
      },
      {
        name: 'workspace_switch',
        description:
          'Move this thread to an absolute directory for future runs. path is an absolute path on this run host: an exact source root, a path inside a source or worktree (relative subpath included), a plain folder, or this thread directory to reset the location. A plain folder is a location only: reads and edits there still need file access rules. On an issue thread the issue owns the location: only a connected source or worktree, and no switch while the issue has an attached worktree. Always a pending owner approval: this run parks, and the decision starts a new run in the new location. reason is required.',
      },
      ...CHANGE_META_TOOLS,
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: (() => {
      const params = {
        agents: ctx.ports.agents,
        resolveScope: () => ctx.scope,
        ownDelegatesOnly: ctx.spec.ownDelegatesOnly === true,
      };
      return [
        ...createAgentsTools(params),
        ...createAgentChangeTools(params),
        ...createAgentModeTools(params),
        ...createModePresetTools(params),
        ...createWorkspaceTools(params),
        createAgentsHandoffTool(params),
        ...createAgentLifecycleTools(params),
        ...createAgentsRunControlTools(),
      ];
    })(),
    instructions:
      'Check the existing roster before creating an agent and reuse a suitable agent when possible. Spawned delegates are one-shot and cannot ask the user questions; include their complete bounded task and needed context in the spawn request. ' +
      'A delegate can be pre-approved with permissions on the spawn call or its definition, but never past a gate its parent holds as deny. Verify the returned result before relying on it. Use agents_handoff only to transfer a top-level thread to another top-level agent.',
  }),
});

export const agentsCapability = basePack;
