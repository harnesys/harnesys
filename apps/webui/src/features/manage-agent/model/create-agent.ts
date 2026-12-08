import {
  type Agent,
  type AgentDraft,
  toClientAgentFromPublic,
  useAgentStore,
} from '@/entities/agent';
import { createAgentInOrg, fetchOrgAgents } from '@/shared/api';
import { mergeAgentConfigFromDraft } from './agent-config-payload';
import { createAgentToolsPayload } from './agent-tools-payload';

export interface CreateAgentResult {
  agent: Agent;
}

export async function createAgent(
  orgId: string,
  draft: AgentDraft,
): Promise<CreateAgentResult | null> {
  const name = draft.name.trim();
  if (!orgId || !name) {
    return null;
  }
  const config = mergeAgentConfigFromDraft(undefined, draft);
  const record = await createAgentInOrg(orgId, {
    name,
    ...(draft.ownerActorId !== undefined ? { ownerActorId: draft.ownerActorId } : {}),
    role: draft.role || 'Operator',
    instructions: draft.instructions,
    parentId: draft.parentId ?? null,
    departmentId: draft.departmentId ?? null,
    enabledPlugins: draft.enabledPlugins,
    ...(draft.selfAdministrationEnabled !== undefined
      ? { selfAdministrationEnabled: draft.selfAdministrationEnabled }
      : {}),
    defaultModeId: draft.defaultModeId ?? null,
    defaultRunDirectory: draft.defaultRunDirectory ?? null,
    defaultWorkspaceRef: draft.defaultWorkspaceRef ?? null,
    sharedSourceIds: draft.sharedSourceIds ?? [],
    sourceLevels: draft.sourceLevels ?? {},
    ...createAgentToolsPayload(draft.tools),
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
