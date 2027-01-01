import type { AgentPublic, UpdateAgentBody } from '@harnesys/contracts';
import type { AgentGraph } from '@harnesys/studio-shared';
import {
  type Agent,
  type AgentCapabilitiesPatch,
  type AgentDraft,
  toClientAgentFromPublic,
  useAgentStore,
} from '@/entities/agent';
import { useThreadStore } from '@/entities/thread';
import { getOrgAgent, updateAgentInOrg } from '@/shared/api';
import { applyCapabilitiesToConfig, mergeAgentConfigFromDraft } from './agent-config-payload';
import { updateAgentToolsPayload } from './agent-tools-payload';

function draftOr<T>(value: T | undefined, fallback: T): T {
  return value !== undefined ? value : fallback;
}

export function buildUpdateAgentBody(input: {
  existing: AgentPublic;
  current: Agent;
  draft: AgentDraft;
  capabilities?: AgentCapabilitiesPatch;
}): UpdateAgentBody {
  const { existing, current, draft, capabilities } = input;
  const config = mergeAgentConfigFromDraft(existing.config, {
    ...draft,
    generation: draftOr(draft.generation, current.generation),
    toolOutput: draftOr(draft.toolOutput, current.toolOutput),
    budget: draftOr(draft.budget, current.budget),
    modes: draft.modes ?? [],
    color: draftOr(draft.color, current.color),
    avatar: draftOr(draft.avatar, current.avatar),
    avatarMode: draftOr(draft.avatarMode, current.avatarMode),
    avatarEmoji: draftOr(draft.avatarEmoji, current.avatarEmoji),
    autoMode: draftOr(draft.autoMode, current.autoMode),
    permissions: draftOr(draft.permissions, current.permissions),
    guards: draftOr(draft.guards, current.guards ?? []),
  });
  applyCapabilitiesToConfig(config, existing.config, capabilities);
  const enabledPlugins = capabilities?.enabledPlugins ?? draft.enabledPlugins;
  const hooks = capabilities?.hooks ?? draft.hooks;
  return {
    name: draft.name.trim() || current.name,
    ...(draft.ownerActorId !== undefined ? { ownerActorId: draft.ownerActorId } : {}),
    role: draft.role,
    instructions: draft.instructions,
    defaultModeId: draft.defaultModeId ?? null,
    defaultWorkspaceRef: draft.defaultWorkspaceRef ?? null,
    executionProfileId: draft.executionProfileId ?? null,
    selfAdministrationEnabled: draft.selfAdministrationEnabled ?? current.selfAdministrationEnabled,
    ...(enabledPlugins !== undefined ? { enabledPlugins } : {}),
    ...(capabilities?.skills !== undefined ? { skills: capabilities.skills } : {}),
    ...(capabilities?.mcpServers !== undefined ? { mcpServers: capabilities.mcpServers } : {}),
    departmentId: draft.departmentId ?? null,
    ...updateAgentToolsPayload(draft.tools !== undefined ? draft.tools : capabilities?.tools),
    ...(draft.budgetUsdDaily !== undefined ? { budgetUsdDaily: draft.budgetUsdDaily } : {}),
    ...(draft.sharedSourceIds !== undefined ? { sharedSourceIds: draft.sharedSourceIds } : {}),
    ...(draft.sourceLevels !== undefined ? { sourceLevels: draft.sourceLevels } : {}),
    ...(hooks !== undefined ? { hooks } : {}),
    config,
  };
}

export async function updateAgent(
  orgId: string,
  agentId: string,
  draft: AgentDraft,
  capabilities?: AgentCapabilitiesPatch,
) {
  const current = useAgentStore.getState().byId(agentId);
  if (!current) {
    return;
  }
  const existing = await getOrgAgent(orgId, agentId);
  const record = await updateAgentInOrg(
    orgId,
    agentId,
    buildUpdateAgentBody({ existing, current, draft, capabilities }),
  );
  const next = toClientAgentFromPublic(record);
  useAgentStore.getState().upsert(next);
  if (next.name === current.name) {
    return;
  }
  useThreadStore.setState((state) => ({
    items: state.items.map((item) => (item.agentId === agentId ? { ...item } : item)),
  }));
}

export async function updateAgentInstructions(
  orgId: string,
  agentId: string,
  instructions: string,
) {
  const record = await updateAgentInOrg(orgId, agentId, { instructions });
  useAgentStore.getState().upsert(toClientAgentFromPublic(record));
}

export async function updateAgentGraphTrace(orgId: string, agentId: string, enabled: boolean) {
  const existing = await getOrgAgent(orgId, agentId);
  const config = { ...(existing.config ?? {}) };
  const current =
    config.observabilityJson !== undefined ? config.observabilityJson : config.observability;
  const next: Record<string, unknown> =
    current && typeof current === 'object' && !Array.isArray(current)
      ? { ...(current as Record<string, unknown>) }
      : {};
  if (enabled) {
    next.graphTrace = true;
  } else {
    delete next.graphTrace;
  }
  if (Object.keys(next).length > 0) {
    config.observabilityJson = next;
  } else {
    delete config.observabilityJson;
  }
  const record = await updateAgentInOrg(orgId, agentId, { config });
  useAgentStore.getState().upsert(toClientAgentFromPublic(record));
}

export async function updateAgentGraph(orgId: string, agentId: string, graph: AgentGraph) {
  const existing = await getOrgAgent(orgId, agentId);
  const record = await updateAgentInOrg(orgId, agentId, {
    config: { ...(existing.config ?? {}), graphJson: graph },
  });
  useAgentStore.getState().upsert(toClientAgentFromPublic(record));
}

export async function updateAgentCapabilities(
  orgId: string,
  agentId: string,
  patch: AgentCapabilitiesPatch,
) {
  const current = useAgentStore.getState().byId(agentId);
  if (!current) {
    return;
  }
  const existing = await getOrgAgent(orgId, agentId);
  const config = { ...(existing.config ?? {}) };
  applyCapabilitiesToConfig(config, existing.config, patch);
  const record = await updateAgentInOrg(orgId, agentId, {
    skills: patch.skills,
    mcpServers: patch.mcpServers,
    enabledPlugins: patch.enabledPlugins,
    ...(patch.hooks !== undefined ? { hooks: patch.hooks } : {}),
    config,
  });
  useAgentStore.getState().upsert(toClientAgentFromPublic(record));
}
