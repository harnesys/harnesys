import {
  type AgentDefinition,
  type CapabilityUniverse,
  createLoadToolsTool,
  isForbiddenWorkflowToolName,
  type PackRegistration,
  type PermissionMap,
  projectToolRegistry,
  resolveCapabilitySet,
  type ToolDefinition,
  WORKFLOW_STEP_TOOL_POLICY,
} from 'harnesys';
import { runModeOf } from '../../application/threads/thread.helpers.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { resolveModeSource } from './mode-source.ts';
import type { OrgPluginWiring } from './org-plugin-wiring.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { applyShellRulePatterns } from './org-runtime-permission-rules.ts';
import {
  presetLookup,
  runAgentDef,
  runModeCapability,
  runPermissions,
} from './prepare-org-target.presets.ts';
import {
  applyWorkflowStepThreadPolicy,
  narrowPermissions,
} from './prepare-org-target.workflow-policy.ts';

export type InitiatorScopeDeps = Pick<
  OrgRuntimeDeps,
  'logger' | 'agents' | 'modes' | 'permissionRules' | 'threads'
>;

export function isDeniedWorkflowTool(name: string): boolean {
  return (
    isForbiddenWorkflowToolName(name) ||
    WORKFLOW_STEP_TOOL_POLICY.denyTools?.includes(name) === true
  );
}

interface ResolvedInitiatorScope {
  definition: AgentDefinition;
  permissions: PermissionMap;
}

async function resolveHostAgentScope(input: {
  agent: AgentRecord;
  orgId: string;
  threadId: string;
  deps: InitiatorScopeDeps;
}): Promise<ResolvedInitiatorScope> {
  const { agent, orgId, threadId, deps } = input;
  const thread =
    deps.threads === undefined ? undefined : await deps.threads.findById(orgId, threadId);
  const activeMode = resolveModeSource({
    threadMode: thread === undefined ? undefined : runModeOf(thread),
    agentDefaultModeId: agent.defaultModeId,
  });
  const modeId =
    activeMode.source === 'agent-default' ? undefined : (activeMode.modeId ?? undefined);
  const presetOf = presetLookup({ orgId, modes: deps.modes });
  let definition = await runAgentDef(agent, modeId, presetOf);
  const mode = await runModeCapability(agent, modeId, presetOf);
  let permissions = await runPermissions(agent, modeId, presetOf);
  if (thread !== undefined) {
    const narrowed = applyWorkflowStepThreadPolicy(definition, thread);
    definition = narrowed.agentDef;
    if (narrowed.permissions !== undefined) {
      permissions = narrowPermissions(permissions, narrowed.permissions);
    }
  }
  if (deps.permissionRules !== undefined) {
    const patterns = await deps.permissionRules.shellPatterns(orgId, agent.id);
    definition = applyShellRulePatterns(definition, patterns);
  }
  // `resolveCapabilitySet` applies `definition.mode` when universe.mode is omitted;
  // pass the resolved mode explicitly to match prepareTarget for agent runs.
  return {
    definition: mode === undefined ? definition : { ...definition, mode },
    permissions,
  };
}

export type ResolvedInitiatorTools =
  | {
      ok: true;
      registry: Map<string, ToolDefinition>;
      permissions: PermissionMap;
      exposure: Record<string, 'direct' | 'deferred'>;
    }
  | { ok: false; message: string; details: Record<string, unknown> };

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: tool scope resolution keeps agent/plugin branches together
export async function resolveInitiatorWorkflowTools(input: {
  orgId: string;
  threadId: string;
  agentId: string;
  deps: InitiatorScopeDeps;
  plugin: OrgPluginWiring;
  packRegistrations: readonly PackRegistration[];
  /** Workflow steps deny workflow/interactive tools; MCP host keeps the agent scope. */
  includeWorkflowPolicy?: boolean;
}): Promise<ResolvedInitiatorTools> {
  const { orgId, threadId, agentId, deps, plugin, packRegistrations } = input;
  const includeWorkflowPolicy = input.includeWorkflowPolicy !== false;
  const agent = await deps.agents.findById(orgId, agentId);
  try {
    let resolved: ResolvedInitiatorScope;
    if (agent === undefined) {
      const pluginAgent = plugin.view.resolvePluginAgent(agentId);
      if (pluginAgent === undefined) {
        return {
          ok: false,
          message: `initiating agent ${agentId} was not found; workflow tool steps run with the initiating agent's tool scope`,
          details: { code: 'permission_denied', agentId },
        };
      }
      resolved = { definition: pluginAgent, permissions: pluginAgent.permissions ?? {} };
    } else {
      resolved = await resolveHostAgentScope({ agent, orgId, threadId, deps });
    }
    const universe: CapabilityUniverse = {
      registrations: [...packRegistrations],
      baseRegistry: new Map(plugin.makeRegistry()),
      roster: [],
      fsSkills: plugin.skills,
      skillsEnabled: false,
      makeLoadTools: (registry) => createLoadToolsTool(projectToolRegistry(registry)),
      ...(resolved.definition.mode === undefined ? {} : { mode: resolved.definition.mode }),
      ...(Object.keys(resolved.permissions).length > 0
        ? { permissions: resolved.permissions }
        : {}),
      ...(includeWorkflowPolicy ? { toolPolicy: WORKFLOW_STEP_TOOL_POLICY } : {}),
    };
    const capabilitySet = resolveCapabilitySet(resolved.definition, universe);
    const registry = new Map<string, ToolDefinition>();
    const exposure: Record<string, 'direct' | 'deferred'> = {};
    for (const [name, entry] of capabilitySet.registry) {
      if (includeWorkflowPolicy && isDeniedWorkflowTool(name)) {
        continue;
      }
      registry.set(name, entry.def);
      exposure[name] = entry.exposure;
    }
    return { ok: true, registry, permissions: resolved.permissions, exposure };
  } catch (error) {
    deps.logger.warn(
      {
        agentId,
        error: error instanceof Error ? error.message : String(error),
      },
      'workflow tool step: initiator tool scope unavailable',
    );
    return {
      ok: false,
      message: `workflow tool scope unavailable: ${error instanceof Error ? error.message : String(error)}`,
      details: { code: 'tool_error', agentId },
    };
  }
}
