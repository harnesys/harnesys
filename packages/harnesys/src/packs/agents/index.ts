import { definePack } from '../../domain/pack.ts';
import type { AgentsCatalogPort } from '../../ports/agents-catalog.ts';
import { createAgentLifecycleTools } from './create-agent-lifecycle-tools.ts';
import { createAgentsHandoffTool } from './create-agents-handoff-tool.ts';
import { createAgentsModesTool } from './create-agents-modes-tool.ts';
import { createAgentsTools } from './create-agents-tools.ts';
import { createAgentsRunControlTools } from './run-control-tools.ts';
import { SPAWN_TOOL_DESCRIPTION } from './spawn-agents-tool.ts';
export interface AgentsCapabilityPorts {
  agents: AgentsCatalogPort;
}
export interface AgentsPackSpec {
  ownDelegatesOnly?: boolean;
}
export const agentsCapability = definePack<AgentsCapabilityPorts, AgentsPackSpec>({
  name: 'agents',
  version: '1.0.0',
  description:
    'Agent catalog: agents_list / agents_create / agents_create_subagent / agents_spawn / agents_handoff / agents_update / agents_delete',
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
        description:
          'The exact tool names to pass as tools on agents_create / agents_create_subagent / agents_update: { tools: [names] }, or { tools: [{ name, description, sideEffect?, operations? }] } with detail: true; query keeps names or descriptions containing a substring. Lists what this deployment wires up plus the core service tools every agent run gets; an unknown name on create or update fails with the nearest matches. Prefer 2-5 names per agent — unused tools cost tokens every step.',
      },
      {
        name: 'agents_list',
        description:
          'List agents in this project (id, name, role, tools, model (graph default node) {provider, model, effort?}, budget, level, parent). Every agent is listed, including delegates of other agents; level and parent show where each one sits. Optional role/name filters; role is not unique. instructions are omitted by default — a role/name filter that isolates a single agent, or verbose: true, returns them in full. tools is the exact allowlist of tool names the agent can call. Prefer reuse via agents_list before agents_create. Spawned children are one-shot with no interactive user: judge fit by tools/model before agents_spawn.',
      },
      {
        name: 'agents_create',
        description:
          'Create an agent in this project. Host runtime only: placed/fleet runs return an actionable error instead of writing. tools is REQUIRED: exact tool names from tools_catalog, prefer 2-5; the host resolves every name to what grants it and enables core for top-level agents. Returns { id, name, role, instructions, parentId, ownerActorId, owner?, ownerWarning, tools, unverifiedTools?, model? (graph default node) {provider, model, effort?}, budget?, permissions? }. The agent inherits the caller owner; check ownerWarning and fix a missing or unusable owner with org_agent_owner_set. Unknown tools fail with nearest matches. tools: [] means no project tools (core services stay exempt). Before creating, load_skill("agent-creator") for graphs, budget, and HITL. Omit graph to let the host build a default ReAct graph; when budget is omitted the host stores { maxSteps: 50, policy: "ask" }. budget.policy is ask|error; budget also accepts warnAtSteps/closeOnExhaustion/extendDefaultPct and rejects unknown fields. Call agents_list first to reuse an existing agent when possible.',
      },
      {
        name: 'agents_create_subagent',
        description:
          'Create a one-shot delegate under the calling agent. Host runtime only: placed/fleet runs return an actionable error instead of writing. tools is REQUIRED: exact tool names from tools_catalog, prefer 2-5; names are resolved by the same rules as agents_create, and core is not auto-added for delegates. Returns { id, name, role, instructions, parentId, ownerActorId, owner?, ownerWarning, tools, unverifiedTools?, model? (graph default node) {provider, model, effort?}, budget?, permissions? }. The delegate inherits the caller owner; check ownerWarning and fix a missing or unusable owner with org_agent_owner_set. Pass model {provider, model, effort?} to seed missing graph nodes; omit it to use the project default. The delegate is a spawn target, cannot ask the user, and cannot use the delegation tools (nesting ban); use agents_create for a standalone project agent.',
      },
      {
        name: 'agents_spawn',
        description: SPAWN_TOOL_DESCRIPTION,
      },
      {
        name: 'modes_list',
        description:
          'List the org agent mode presets ({ id, name, description }); pass an id as modeId on an automation target to pin the mode every fire runs with.',
      },
      {
        name: 'agents_status',
        description:
          'Board of background subagents: no spawnId = cheap dashboard (counts + one row per child), spawnId = one child detail (tail/error/effects), output: true adds its final output.',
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
        description:
          'Patch name/role/instructions, the graph default-node model, budget/permissions/tools of an agent (scope: whole org by default, own delegates only when the owner set ownDelegatesOnly). Host runtime only: placed/fleet runs return an actionable error instead of writing. graph/modes and their *Json keys are owner-only config escapes and are rejected here. tools replaces the allowlist with exact names from tools_catalog, replaceable only on delegates you created (never clearable; unknown names fail with the nearest matches and the agent gains what provides them). permissions replaces the stored op → allow|ask|deny map and always asks the user for approval; passing it inside config fails. model rewrites the graph default node {provider, model, effort?}. budget replaces the stored budget (omitted fields drop out): maxSteps/maxTokens/deadlineMs (integers >= 1), policy ask|error, tuning warnAtSteps/closeOnExhaustion/extendDefaultPct — same shape as agents_create, at least one field required. Ownership is not changed here; use org_agent_owner_set with an active person actorId. Returns { agentId }. agentId accepts an exact id, a unique id prefix (8+ chars), or a name.',
      },
      {
        name: 'agents_delete',
        description:
          'Remove your own delegate that is not running anywhere; project UI manages top-level agents. Host runtime only: placed/fleet runs return an actionable error instead of writing. Refuses an agent with an active run (stop it in its thread first). Returns { removed, name }. agentId accepts an exact id, a unique id prefix (8+ chars), or a name.',
      },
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
        createAgentsModesTool(params),
        createAgentsHandoffTool(params),
        ...createAgentLifecycleTools(params),
        ...createAgentsRunControlTools(),
      ];
    })(),
    notes: () => [
      {
        tag: 'agent-tools',
        text:
          'Check the existing roster before creating an agent and reuse a suitable agent when possible. Spawned delegates are one-shot and cannot ask the user questions; include their complete bounded task and needed context in the spawn request. ' +
          'A delegate can be pre-approved with permissions on the spawn call or its definition, but never past a gate its parent holds as deny. Verify the returned result before relying on it. Use agents_handoff only to transfer a top-level thread to another top-level agent.',
      },
    ],
  }),
});
