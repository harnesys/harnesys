import type { AgentPresetBody, AgentPublic, AgentSourceLevel } from '@harnesys/contracts';
import { defaultAgentCompaction } from '@harnesys/studio-shared';
import {
  type Agent,
  initialsFromName,
  toClientAgentFromPublic,
  useAgentStore,
} from '@/entities/agent';
import { createAgentFromPresetInOrg } from '@/shared/api';
import { refreshOrgAgents } from './create-agent';

export interface CreateAgentFromPresetResult {
  agent: Agent;
}

export function agentDraftFromPreset(body: AgentPresetBody): Agent {
  const root = body.agent;
  const sharedSources = root.sources.filter((source) => source.shared);
  const sourceLevels: Record<string, AgentSourceLevel> = {};
  for (const source of sharedSources) {
    if (source.level !== undefined) {
      sourceLevels[source.id] = source.level;
    }
  }
  const tools = stringArrayOf(root.config.toolsJson ?? root.config.tools);
  const synthetic: AgentPublic = {
    id: '00000000-0000-4000-8000-000000000000',
    orgId: '',
    name: root.name,
    role: root.role,
    instructions: root.instructions,
    primaryModel: null,
    budgetUsdDaily: root.budgetUsdDaily ?? null,
    selfAdministrationEnabled: root.config.selfAdministrationEnabled === true,
    level: 'top',
    parentId: null,
    departmentId: null,
    owner: null,
    executionProfileId: root.executionProfile?.id ?? null,
    status: 'active',
    sharedSourceIds: sharedSources.map((source) => source.id),
    sourceLevels,
    secretNames: [...root.secretNames],
    skills: [...root.skills],
    ...(tools !== undefined ? { tools } : {}),
    mcpServers: [...root.mcpServers],
    enabledPlugins: { ...root.enabledPlugins },
    defaultModeId: root.defaultModeId ?? null,
    defaultWorkspaceRef: root.defaultWorkspaceRef ?? null,
    config: root.config,
    hooks: root.hooks,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const draft = toClientAgentFromPublic(synthetic);
  return {
    ...draft,
    id: '',
    orgId: '',
    parentId: null,
    departmentId: null,
    owner: null,
    color: typeof root.config.color === 'string' ? root.config.color : null,
    compaction: draft.compaction ?? defaultAgentCompaction(),
    initials: initialsFromName(root.name),
  };
}

function stringArrayOf(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    return undefined;
  }
  return [...value];
}

export async function createAgentFromPreset(
  orgId: string,
  presetId: string,
  options?: {
    parentId?: string | null;
    name?: string;
  },
): Promise<CreateAgentFromPresetResult | null> {
  if (!orgId || !presetId) {
    return null;
  }
  const record = await createAgentFromPresetInOrg(orgId, {
    presetId,
    ...(options?.parentId !== undefined ? { parentId: options.parentId } : {}),
    ...(options?.name?.trim() ? { name: options.name.trim() } : {}),
  });
  const agent = toClientAgentFromPublic(record);
  useAgentStore.getState().upsert(agent);
  await refreshOrgAgents(orgId);
  return { agent };
}
