import type { AgentGraph } from '@harnesys/studio-shared';
import {
  type AgentCapabilitiesPatch,
  type AgentDraft,
  toClientAgentFromPublic,
  useAgentStore,
} from '@/entities/agent';
import { useThreadStore } from '@/entities/thread';
import { getOrgAgent, updateAgentInOrg } from '@/shared/api';
import { mergeAgentConfigFromDraft, writeCapabilities } from './agent-config-payload';
import { updateAgentToolsPayload } from './agent-tools-payload';

export async function updateAgent(orgId: string, agentId: string, draft: AgentDraft) {
  const current = useAgentStore.getState().byId(agentId);
  if (!current) {
    return;
  }
  const generation = draft.generation !== undefined ? draft.generation : current.generation;
  const toolOutput = draft.toolOutput !== undefined ? draft.toolOutput : current.toolOutput;
  const budget = draft.budget !== undefined ? draft.budget : current.budget;
  const existing = await getOrgAgent(orgId, agentId);
  const config = mergeAgentConfigFromDraft(existing.config, {
    ...draft,
    generation,
    toolOutput,
    budget,
    modes: draft.modes ?? [],
    color: draft.color !== undefined ? draft.color : current.color,
    avatar: draft.avatar !== undefined ? draft.avatar : current.avatar,
    avatarMode: draft.avatarMode !== undefined ? draft.avatarMode : current.avatarMode,
    avatarEmoji: draft.avatarEmoji !== undefined ? draft.avatarEmoji : current.avatarEmoji,
    permissions: draft.permissions !== undefined ? draft.permissions : current.permissions,
  });
  const record = await updateAgentInOrg(orgId, agentId, {
    name: draft.name.trim() || current.name,
    ...(draft.ownerActorId !== undefined ? { ownerActorId: draft.ownerActorId } : {}),
    role: draft.role,
    instructions: draft.instructions,
    defaultModeId: draft.defaultModeId ?? null,
    defaultWorkspaceRef: draft.defaultWorkspaceRef ?? null,
    executionProfileId: draft.executionProfileId ?? null,
    selfAdministrationEnabled: draft.selfAdministrationEnabled ?? current.selfAdministrationEnabled,
    enabledPlugins: draft.enabledPlugins,
    departmentId: draft.departmentId ?? null,
    ...updateAgentToolsPayload(draft.tools),
    ...(draft.budgetUsdDaily !== undefined ? { budgetUsdDaily: draft.budgetUsdDaily } : {}),
    ...(draft.sharedSourceIds !== undefined ? { sharedSourceIds: draft.sharedSourceIds } : {}),
    ...(draft.sourceLevels !== undefined ? { sourceLevels: draft.sourceLevels } : {}),
    ...(draft.hooks !== undefined ? { hooks: draft.hooks } : {}),
    config,
  });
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
  if (patch.capabilities !== undefined) {
    writeCapabilities(config, existing.config, patch.capabilities, patch.capabilitiesTouched);
  }
  if (patch.compaction !== undefined) {
    config.compactionJson = patch.compaction;
  }
  const record = await updateAgentInOrg(orgId, agentId, {
    skills: patch.skills,
    mcpServers: patch.mcpServers,
    enabledPlugins: patch.enabledPlugins,
    ...(patch.hooks !== undefined ? { hooks: patch.hooks } : {}),
    config,
  });
  useAgentStore.getState().upsert(toClientAgentFromPublic(record));
}
