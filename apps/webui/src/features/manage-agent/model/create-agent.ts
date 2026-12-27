import {
  type Agent,
  type AgentCapabilitiesPatch,
  type AgentDraft,
  toClientAgentFromPublic,
  useAgentStore,
} from '@/entities/agent';
import { createAgentInOrg, fetchOrgAgents } from '@/shared/api';
import { applyCapabilitiesToConfig, mergeAgentConfigFromDraft } from './agent-config-payload';
import { createAgentToolsPayload } from './agent-tools-payload';

export interface CreateAgentResult {
  agent: Agent;
}

export async function createAgent(
  orgId: string,
  draft: AgentDraft,
  capabilities?: AgentCapabilitiesPatch,
): Promise<CreateAgentResult | null> {
  const name = draft.name.trim();
  if (!orgId || !name) {
    return null;
  }
  const config = mergeAgentConfigFromDraft(undefined, draft);
  applyCapabilitiesToConfig(config, undefined, capabilities);
  const enabledPlugins = capabilities?.enabledPlugins ?? draft.enabledPlugins;
  const hooks = capabilities?.hooks ?? draft.hooks;
  const record = await createAgentInOrg(orgId, {
    name,
    ...(draft.ownerActorId !== undefined ? { ownerActorId: draft.ownerActorId } : {}),
    role: draft.role || 'Operator',
    instructions: draft.instructions,
    parentId: draft.parentId ?? null,
    departmentId: draft.departmentId ?? null,
    ...(enabledPlugins !== undefined ? { enabledPlugins } : {}),
    ...(capabilities?.skills !== undefined ? { skills: capabilities.skills } : {}),
    ...(capabilities?.mcpServers !== undefined ? { mcpServers: capabilities.mcpServers } : {}),
    ...(hooks !== undefined ? { hooks } : {}),
    ...(draft.selfAdministrationEnabled !== undefined
      ? { selfAdministrationEnabled: draft.selfAdministrationEnabled }
      : {}),
    defaultModeId: draft.defaultModeId ?? null,
    defaultWorkspaceRef: draft.defaultWorkspaceRef ?? null,
    sharedSourceIds: draft.sharedSourceIds ?? [],
    sourceLevels: draft.sourceLevels ?? {},
    ...createAgentToolsPayload(draft.tools !== undefined ? draft.tools : capabilities?.tools),
    ...(Object.keys(config).length > 0 ? { config } : {}),
  });
  const agent = toClientAgentFromPublic(record);
  useAgentStore.getState().upsert(agent);
  return { agent };
}

export async function refreshOrgAgents(orgId: string): Promise<Agent[]> {
  const response = await fetchOrgAgents(orgId);
  const agents = response.items
    .filter((item) => item.status !== 'archived')
    .map(toClientAgentFromPublic);
  useAgentStore.getState().replaceOrg(orgId, agents);
  return agents;
}
