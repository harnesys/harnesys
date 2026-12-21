import { defaultAgentCompaction } from '@harnesys/studio-shared';
import {
  type Agent,
  initialsFromName,
  toClientAgentFromPublic,
  useAgentStore,
} from '@/entities/agent';
import { createAgentFromPresetInOrg } from '@/shared/api';
import type { AgentPresetRecord } from '@/shared/api/agents';
import { refreshOrgAgents } from './create-agent';
export interface CreateAgentFromPresetResult {
  agent: Agent;
}
export function agentDraftFromPreset(preset: AgentPresetRecord): Agent {
  return {
    id: '',
    name: preset.name,
    orgId: '',
    parentId: null,
    departmentId: null,
    owner: null,
    primaryModel: null,
    role: preset.role,
    instructions: preset.instructions,
    color: preset.color ?? null,
    avatar: null,
    avatarMode: 'initials',
    avatarEmoji: 'robot',
    generation: null,
    toolOutput: null,
    budget: preset.budget ?? null,
    budgetUsdDaily: null,
    selfAdministrationEnabled: false,
    memoryPolicy: null,
    compaction: defaultAgentCompaction(),
    skills: preset.skills ?? [],
    mcpServers: preset.mcpServers ?? [],
    ...(preset.tools !== undefined ? { tools: preset.tools } : {}),
    graph: preset.graph ?? { nodes: {}, edges: [] },
    capabilities: preset.capabilities ?? {},
    capabilitiesExplicit: preset.capabilities !== undefined,
    capabilitiesDefaulted: preset.capabilities === undefined,
    permissions: preset.permissions ?? null,
    sharedSourceIds: [],
    sourceLevels: {},
    hooks: [],
    enabledPlugins: {},
    defaultModeId: null,
    defaultWorkspaceRef: null,
    executionProfileId: null,
    modes: [],
    createdAt: '',
    updatedAt: '',
    status: 'idle',
    initials: initialsFromName(preset.name),
    lastActiveAt: '',
    currentTask: '',
  };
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
