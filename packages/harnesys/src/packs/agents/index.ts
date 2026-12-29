import { definePack, type PackToolMeta } from '../../domain/pack.ts';
import type { AgentsCatalogPort } from '../../ports/agents-catalog.ts';
import { createAgentChangeTools } from './agent-change-tools.ts';
import { createAgentLifecycleTools } from './create-agent-lifecycle-tools.ts';
import { createAgentModeTools } from './create-agent-mode-tools.ts';
import { createAgentsHandoffTool } from './create-agents-handoff-tool.ts';
import { createAgentsTools } from './create-agents-tools.ts';
import { createModePresetTools } from './create-mode-preset-tools.ts';
import { agentsDelegateMetaDescription } from './delegate-agents-tool.ts';
import { createAgentsRunControlTools } from './run-control-tools.ts';
import { createWorkspaceTools } from './workspace-tools.ts';
export interface AgentsCapabilityPorts {
  agents: AgentsCatalogPort;
}
export interface AgentsPackSpec {
  ownDelegatesOnly?: boolean;
}

const MANAGE_META_DESCRIPTION =
  'Manage an existing agent by action. action "update": patch name/role/instructions, the graph default-node model, status, model and permissions of an agent (scope: whole org by default, own delegates only when the owner set ownDelegatesOnly). Host runtime only: placed/fleet runs return an actionable error instead of writing. Capability fields (tools, budget, skills, defaultModeId, mcpServers, enabledPlugins, sharedSourcePaths, sourceLevels, secretNames) are managed through agent_change_set and are rejected here with a pointer; self changes need self-administration enabled in your own settings and another agent needs its owner approval, and the change-set records the expansion gate and diff. parentId and budgetUsdDaily are owner-only here: change them in the project UI. permissions replaces the stored permission map (tool:<toolName> and tool:<toolName>:<action> keys → allow|ask|deny) and always asks the user for approval; passing it inside config fails. graph/modes and their *Json keys are owner-only config escapes and are rejected here. Ownership is not changed here; use org_agent_owner_set with an active person actorId. Returns { agentId }. action "delete": remove your own delegate that is not running anywhere; project UI manages top-level agents. Refuses an agent with an active run (stop it in its thread first). Returns { removed, name }. agentId accepts an exact id, a unique id prefix (8+ chars), or a name.';

const TOOLS_CATALOG_META_DESCRIPTION =
  'The exact tool names to pass as tools on agents_create (action agent or subagent), or through agent_change_set changes.tools when changing an existing agent (self changes need self-administration enabled in your own settings). scope "deployment" (default) is the platform view of what this deployment wires up plus the core service tools; scope "agent" is one agent\'s configured default-mode grants snapshot from the same source as agents_get (agentId defaults to you) — rows { name, exposure, state, source, gate, group? } plus verification, not your current run: the run\'s loadable set comes from load_tools. Default { tools: [names] }; detail: true returns rows. Filters: query, exposure (direct|deferred|none|all), state, source, group. Paginated: { count, total, offset, nextOffset?, note? }; limit default 100, max 500. An unknown name on create or agent_change_set fails with the nearest matches. Prefer 2-5 names per agent — unused tools cost tokens every step.';

const CHANGE_META_TOOLS: PackToolMeta[] = [
  {
    name: 'agents_get',
    description:
      'Read one agent as the self-administration model sees it: budget, permissions, skills, tools, modeId/mode, local modes, sharedSourcePaths + path-keyed sourceLevels, exposure {default, direct, deferred}, grants [{name, exposure, gate, source, state}] where exposure is null unless the tool is granted, and verification {unverifiedTools, deadRefs}. agentId accepts an exact id, a unique id prefix (8+ chars), or a name and defaults to the caller. Optional sections (identity, instructions, budget, permissions, skills, tools, modes, exposure, sources, grants, verification) returns only those fields; grant filters grantsQuery/grantsState/grantsExposure/grantsSource/grantsGroup, grantsSort (name|state|source|exposure|gate), grantsLimit (1..500, default 100) and grantsOffset page grants with grantsTotal/grantsCount/grantsOffset/grantsLimit/grantsNextOffset?. Use it before and after agent_change_set.',
  },
  {
    name: 'agent_change_set',
    description:
      "Request a capability change on an agent as one recorded change-set. changes takes at least one of tools, exposure, budget, skills, permissions, modeId, modes, mcpServers, enabledPlugins, sharedSourcePaths, sourceLevels, secretNames; fields replace stored values (null clears tools/budget/modes). Self changes need self-administration enabled in your settings; another agent needs its owner's approval. A self narrowing or exact undo of your latest self-applied change applies at once; any expansion or cross-agent change becomes one pending owner approval with the full diff. Applied changes take effect from the next run; a pending approval parks the run and the owner's decision starts a new run with the outcome and updated capabilities. The derived agents ask gate is skipped, but explicit tool:<name>/tool:<name>:<action> ask policies still prompt and a deny permission still blocks. sharedSourcePaths are absolute source roots on this run host; sourceLevels is keyed by those paths; capabilityDelta and diff render paths. reason is required (1..1000 chars). Returns {changeId, status, effectiveFrom: next-run|after-approval, note, capabilityDelta, diff, approvalId?, expiresAt?}. Read agents_get before and after; field, mode and budget details live in the agent-creator skill.",
  },
  {
    name: 'agent_change_revert',
    description:
      'Revert an applied update change to your own agent, restoring the exact before state recorded in the change; refuses with AGENT_CHANGE_CONFLICT when the agent changed since, and delete changes are not revertible. Changes to another agent can only be reverted by the owner. Returns {restored: true, diff}.',
  },
];

const PACK_DESCRIPTION =
  'Agent catalog: agents_list / agents_get / agents_create / agents_spawn / agents_handoff / agents_manage / agent_change_set / agent_change_revert / modes_list / modes / mode_presets / workspace_switch. agents_spawn runs another agent in its own child thread with send/retry/history/stop like a normal thread. Self changes need self-administration enabled in your own settings; changes to another agent or a thread move need owner approval.';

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
          'Limit agents_manage action "update" to delegates created by the calling agent (delete is always own-delegates-only).',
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
          'Create an agent by action. action "agent" makes a standalone top-level agent in this project (sidebar-visible, own threads, core auto-added); action "subagent" makes a one-shot delegate under the calling agent for agents_spawn (core not auto-added; nesting ban: agents_*, modes, modes_list, mode_presets, tools_catalog and agent_change_* are unavailable to delegates). Host runtime only: placed/fleet runs return an actionable error instead of writing. tools is REQUIRED: exact tool names from tools_catalog, prefer 2-5; the host resolves every name to what grants it and unknown tools fail with nearest matches. Returns { id, name, role, instructions, parentId, ownerActorId, owner?, ownerWarning, tools, unverifiedTools?, model? (graph default node) {provider, model, effort?}, budget?, permissions? }. The agent inherits the caller owner; check ownerWarning and fix a missing or unusable owner with org_agent_owner_set. Before creating, load_skill("agent-creator") for graphs, budget, and HITL. Omit graph to let the host build a default ReAct graph; when budget is omitted the host stores { maxSteps: 50, policy: "ask" } (action "subagent" forces policy "error"; budget.policy is ask|error for action "agent" and "error" only for action "subagent"). budget also accepts warnAtSteps/closeOnExhaustion/extendDefaultPct and rejects unknown fields. modeId applies to action "subagent" and copies an agent-local mode from you or an org preset into the delegate as its default mode. mcpServers applies to action "agent" only. Subagent permissions are pre-approved here and intersected with yours. tools: [] means no project tools (core services stay exempt). Call agents_list first to reuse an existing agent when possible.',
      },
      {
        name: 'agents_spawn',
        description: agentsDelegateMetaDescription(),
      },
      {
        name: 'modes_list',
        description:
          'List org mode presets and the local modes of one agent (agentId defaults to you): instructions, skills, exposure overrides/default, permissions, and the exact tools allowlist. active: { modeId, source } is the mode your current run gets and the layer that binds it (thread | agent-default | none; omitted when the host cannot read the thread binding). Read this before mode writes.',
      },
      {
        name: 'modes',
        description:
          'Manage local execution modes of an agent by action: create (id, name and reason required; exact tool names, not packs; optional exposure/exposureDefault), update by id (only passed fields change, omitted exposure/exposureDefault are preserved; tools null inherits every agent tool, tools [] removes all project tools, permissions/exposure/exposureDefault null clear them), delete by id (a default pointing at it falls back to the built-in default), or switch (move this thread to another local mode of the calling agent with modeId and reason; always a pending owner approval: the run parks, and the decision starts a new run in the new mode). Create/update/delete: a self narrowing is written to the stored config at once and takes effect from the next run; another agent or an expansion becomes a pending owner approval. Returns the change-set result.',
      },
      {
        name: 'mode_presets',
        description:
          'Manage org mode presets by action: create (id and name required; exact tool names, not packs, with optional per-tool exposure overrides; exposureDefault is agent-local only), update by id (only passed fields change; tools null keeps every agent tool, tools [] removes all project tools, exposure replaces overrides), delete by id. Installing a preset into an agent is a separate change; agents that already installed it keep their copy. Writes immediately and is recorded in the org audit.',
      },
      {
        name: 'agents_run',
        description:
          'In-thread background subagent control (graph control:spawn / map / legacy spawnId children only — agents_spawn thread children are invisible here; use agents_spawn history/send/stop with threadId). action "status" (read) is a one-shot diagnostic snapshot — no spawnId = board (counts + one row per child), spawnId = one child detail (tail/error/effects), output: true adds its final output once settled; not a wait API, repeated polls of an unchanged running target return poll_loop_denied; "send" (write) steers a running child with text applied at its next safe point; "stop" (write) stops a running child.',
      },
      {
        name: 'agents_handoff',
        description:
          'Pass this thread to another agent (current speaker changes, origin stays). The graph then runs control:handoff. agentId from agents_list or agents_create. This is not the tool name control:handoff. Top-level agents only; delegates must be run via agents_spawn.',
      },
      {
        name: 'agents_manage',
        description: MANAGE_META_DESCRIPTION,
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
