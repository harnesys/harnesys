import { defaultAgentCompaction } from '@harnesys/studio-shared';
import { create } from 'zustand';
import { randomUUID } from '@/shared/lib/random-uuid';
import { type Agent, type AgentDraft, type AgentPatch, initialsFromName } from './agent';
import { primaryModelOfGraph } from './agent-primary';

interface AgentStore {
  items: Agent[];
  byId: (id: string) => Agent | undefined;
  inOrg: (orgId: string) => Agent[];
  create: (orgId: string, draft: AgentDraft) => Agent | null;
  upsert: (agent: Agent) => void;
  replaceOrg: (orgId: string, agents: Agent[]) => void;
  update: (agentId: string, patch: AgentPatch) => void;
  remove: (agentId: string) => void;
}
function patchedAgent(agent: Agent, patch: AgentPatch, name?: string): Agent {
  return {
    ...agent,
    name: name ?? agent.name,
    role: patch.role !== undefined ? patch.role.trim() || agent.role : agent.role,
    instructions: patch.instructions !== undefined ? patch.instructions.trim() : agent.instructions,
    primaryModel: patch.graph !== undefined ? primaryModelOfGraph(patch.graph) : agent.primaryModel,
    budget: patch.budget !== undefined ? patch.budget : agent.budget,
    budgetUsdDaily:
      patch.budgetUsdDaily !== undefined ? patch.budgetUsdDaily : agent.budgetUsdDaily,
    compaction: patch.compaction !== undefined ? patch.compaction : agent.compaction,
    departmentId: patch.departmentId !== undefined ? patch.departmentId : agent.departmentId,
    skills: patch.skills !== undefined ? patch.skills : agent.skills,
    mcpServers: patch.mcpServers !== undefined ? patch.mcpServers : agent.mcpServers,
    graph: patch.graph !== undefined ? patch.graph : agent.graph,
    capabilities: patch.capabilities !== undefined ? patch.capabilities : agent.capabilities,
    hooks: patch.hooks !== undefined ? patch.hooks : agent.hooks,
    enabledPlugins:
      patch.enabledPlugins !== undefined ? patch.enabledPlugins : agent.enabledPlugins,
    defaultModeId: patch.defaultModeId !== undefined ? patch.defaultModeId : agent.defaultModeId,
    defaultRunDirectory:
      patch.defaultRunDirectory !== undefined
        ? patch.defaultRunDirectory
        : agent.defaultRunDirectory,
    defaultWorkspaceRef:
      patch.defaultWorkspaceRef !== undefined
        ? patch.defaultWorkspaceRef
        : agent.defaultWorkspaceRef,
    modes: patch.modes !== undefined ? patch.modes : agent.modes,
    initials: name ? initialsFromName(name) : agent.initials,
  };
}
function removeAgent(items: Agent[], agentId: string): Agent[] {
  return items.filter((agent) => agent.id !== agentId);
}
function draftToAgent(orgId: string, draft: AgentDraft, name: string): Agent {
  const now = new Date().toISOString();
  const graph = draft.graph ?? { nodes: {}, edges: [] };
  const primaryModel = primaryModelOfGraph(graph);
  return {
    id: randomUUID(),
    orgId,
    parentId: draft.parentId ?? null,
    departmentId: null,
    owner: null,
    name,
    primaryModel,
    role: draft.role.trim() || 'Operator',
    instructions: draft.instructions.trim(),
    generation: draft.generation ?? null,
    toolOutput: draft.toolOutput ?? null,
    budget: draft.budget ?? null,
    budgetUsdDaily: draft.budgetUsdDaily ?? null,
    selfAdministrationEnabled: draft.selfAdministrationEnabled ?? false,
    memoryPolicy: draft.memoryPolicy ?? null,
    compaction: draft.compaction === undefined ? defaultAgentCompaction() : draft.compaction,
    skills: [],
    mcpServers: [],
    graph,
    capabilities: draft.capabilities ?? {},
    permissions: draft.permissions ?? null,
    sharedSourceIds: draft.sharedSourceIds ?? [],
    sourceLevels: draft.sourceLevels ?? {},
    color: draft.color ?? null,
    avatar: draft.avatar ?? null,
    hooks: draft.hooks ?? [],
    enabledPlugins: draft.enabledPlugins ?? {},
    defaultModeId: draft.defaultModeId ?? null,
    defaultRunDirectory: draft.defaultRunDirectory ?? null,
    defaultWorkspaceRef: draft.defaultWorkspaceRef ?? null,
    executionProfileId: draft.executionProfileId ?? null,
    modes: draft.modes ?? [],
    createdAt: now,
    updatedAt: now,
    status: 'idle',
    initials: initialsFromName(name),
    lastActiveAt: now,
    currentTask: primaryModel ? 'Ready.' : 'Set a graph model to chat.',
  };
}
function upsertAgent(items: Agent[], agent: Agent): Agent[] {
  return items.some((item) => item.id === agent.id)
    ? items.map((item) => (item.id === agent.id ? agent : item))
    : [...items, agent];
}
export const useAgentStore = create<AgentStore>((set, get) => ({
  items: [],
  byId: (id) => get().items.find((item) => item.id === id),
  inOrg: (orgId) => get().items.filter((item) => item.orgId === orgId),
  create: (orgId, draft) => {
    const name = draft.name.trim();
    if (!orgId || !name) {
      return null;
    }
    const agent = draftToAgent(orgId, draft, name);
    set((state) => ({ items: [...state.items, agent] }));
    return agent;
  },
  upsert: (agent) => {
    set((state) => ({ items: upsertAgent(state.items, agent) }));
  },
  replaceOrg: (orgId, agents) => {
    set((state) => ({
      items: [...state.items.filter((item) => item.orgId !== orgId), ...agents],
    }));
  },
  update: (agentId, patch) => {
    const current = get().items.find((agent) => agent.id === agentId);
    if (!current) {
      return;
    }
    if (patch.name !== undefined && !patch.name.trim()) {
      return;
    }
    const name = patch.name?.trim();
    set((state) => ({
      items: state.items.map((agent) =>
        agent.id === agentId ? patchedAgent(agent, patch, name) : agent,
      ),
    }));
  },
  remove: (agentId) => {
    set((state) => ({ items: removeAgent(state.items, agentId) }));
  },
}));
