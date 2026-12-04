import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';

export class MemoryAgents extends AgentRegistryPort {
  private readonly rows = new Map<string, AgentRecord>();

  seed(agent: AgentRecord): AgentRecord {
    this.rows.set(agent.id, agent);
    return agent;
  }

  async list(orgId: string): Promise<AgentRecord[]> {
    return [...this.rows.values()].filter((row) => row.orgId === orgId);
  }

  async findById(orgId: string, id: string): Promise<AgentRecord | undefined> {
    const row = this.rows.get(id);
    return row?.orgId === orgId ? row : undefined;
  }

  async findByName(orgId: string, name: string): Promise<AgentRecord | undefined> {
    return (await this.list(orgId)).find((row) => row.name === name);
  }

  async insert(rec: AgentRecord): Promise<AgentRecord> {
    return this.seed(rec);
  }

  async update(orgId: string, id: string, patch: AgentPatch): Promise<AgentRecord> {
    const row = await this.findById(orgId, id);
    if (!row) {
      throw new Error(`agent not found: ${id}`);
    }
    const next = { ...row, ...patch };
    this.rows.set(id, next);
    return next;
  }

  async delete(_orgId: string, id: string): Promise<void> {
    this.rows.delete(id);
  }
}

export function memoryAgent(
  overrides: Partial<AgentRecord> & Pick<AgentRecord, 'id'>,
): AgentRecord {
  const now = new Date().toISOString();
  return {
    orgId: 'org-1',
    name: overrides.id,
    role: 'agent',
    instructions: '',
    modelId: 'model-1',
    budgetUsdDaily: null,
    level: 'delegate',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    defaultRunDirectory: null,
    config: {},
    hooks: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}
