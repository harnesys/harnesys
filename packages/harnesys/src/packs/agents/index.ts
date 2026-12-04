import { definePack } from '../../domain/pack.ts';
import type { AgentsCatalogPort } from '../../ports/agents-catalog.ts';
import { createAgentLifecycleTools } from './create-agent-lifecycle-tools.ts';
import { createAgentsHandoffTool } from './create-agents-handoff-tool.ts';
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
        name: 'packs_tools',
        description:
          'Per-source tool inventory (pack/host/mcp) for composing minimal tool sets: compact by default ({source, availability: enabled|owner-disabled|not-granted|runtime-unavailable, reason?, tools: [names], disabledTools?, deferred?, toolCount?, allowed?}); pass a pack filter or detail: true for full tool objects (description, sideEffect, operations). Pack assignments support { spec?, disabledTools?, exposure? }. allowed is the intersection with the agent allowlist; tools are never hidden by it.',
      },
      {
        name: 'agents_list',
        description:
          'List agents in this project (id, name, role, packs, packsDisabled, tools, model (graph default node) {provider, model, effort?}, budget, level, parent). Optional role/name filters; role is not unique. instructions are omitted by default — a role/name filter that isolates a single agent, or verbose: true, returns them in full. packs lists enabled source assignments; packsDisabled lists owner-disabled packs (false/null only); tools is the exact allowlist that further narrows pack/host tools. Prefer reuse via agents_list before agents_create. Spawned children are one-shot with no interactive user: judge fit by packs/tools/model before agents_spawn.',
      },
      {
        name: 'agents_create',
        description:
          'Create an agent in this project. Host runtime only: placed/fleet runs return an actionable error instead of writing. tools is REQUIRED: exact tool names from packs_tools, prefer 2-5; packs are inferred unless passed explicitly, and an omitted packs map also enables core for top-level agents. Returns { id, name, role, instructions, parentId, ownerActorId, owner?, ownerWarning, tools, packs, packsConfig?, unverifiedTools?, model? (graph default node) {provider, model, effort?}, budget?, permissions? }. The agent inherits the caller owner; check ownerWarning and fix a missing or unusable owner with org_agent_owner_set. Unknown or ambiguous tools fail with nearest matches; explicit packs must cover every requested tool and disabledTools wins. tools: [] means no pack or host tools (core services stay exempt). Before creating, load_skill("agent-creator") for graphs, packs, budget, and HITL. Omit graph to let the host build a default ReAct graph; when budget is omitted the host stores { maxSteps: 50, policy: "ask" }. budget.policy is ask|error; budget also accepts warnAtSteps/closeOnExhaustion/extendDefaultPct and rejects unknown fields. Call agents_list first to reuse an existing agent when possible.',
      },
      {
        name: 'agents_create_subagent',
        description:
          'Create a one-shot delegate under the calling agent. Host runtime only: placed/fleet runs return an actionable error instead of writing. tools is REQUIRED: exact tool names from packs_tools, prefer 2-5; packs are inferred unless passed explicitly, and core is not auto-added for delegates. Returns { id, name, role, instructions, parentId, ownerActorId, owner?, ownerWarning, tools, packs, packsConfig?, unverifiedTools?, model? (graph default node) {provider, model, effort?}, budget?, permissions? }. The delegate inherits the caller owner; check ownerWarning and fix a missing or unusable owner with org_agent_owner_set. Pass model {provider, model, effort?} to seed missing graph nodes; omit it to use the project default. The delegate is a spawn target, cannot ask the user, cannot enable the agents pack or its tools; use agents_create for a standalone project agent.',
      },
      {
        name: 'agents_spawn',
        description: SPAWN_TOOL_DESCRIPTION,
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
          "Patch name/role/instructions, the graph default-node model, budget/permissions/tools of an agent (scope: whole org by default, own delegates only with pack spec ownDelegatesOnly). Host runtime only: placed/fleet runs return an actionable error instead of writing. graph/packs/capabilities/modes and their *Json keys are owner-only config escapes and are rejected here. tools replaces the allowlist only on your own delegates (never clearable; every tool must already belong to the target's enabled packs). permissions replaces the stored op → allow|ask|deny map and always asks the user for approval; passing it inside config fails. model rewrites the graph default node {provider, model, effort?}. budget replaces the stored budget (omitted fields drop out): maxSteps/maxTokens/deadlineMs (integers >= 1), policy ask|error, tuning warnAtSteps/closeOnExhaustion/extendDefaultPct — same shape as agents_create, at least one field required. Ownership is not changed here; use org_agent_owner_set with an active person actorId. Returns { agentId }. agentId accepts an exact id, a unique id prefix (8+ chars), or a name.",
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
