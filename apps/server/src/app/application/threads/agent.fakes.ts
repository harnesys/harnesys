import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';

export class MemoryAgents extends AgentRegistryPort {
  private readonly rows = new Map<string, AgentRecord>();

  seed(agent: AgentRecord): AgentRecord {
    this.rows.set(agent.id, agent);
    return agent;
  }

  list(orgId: string): AgentRecord[] {
    return [...this.rows.values()].filter((row) => row.orgId === orgId);
  }

  findById(orgId: string, id: string): AgentRecord | undefined {
    const row = this.rows.get(id);
    return row?.orgId === orgId ? row : undefined;
  }

  findByName(orgId: string, name: string): AgentRecord | undefined {
    return this.list(orgId).find((row) => row.name === name);
  }

  insert(rec: AgentRecord): AgentRecord {
    return this.seed(rec);
  }

  update(orgId: string, id: string, patch: AgentPatch): AgentRecord {
    const row = this.findById(orgId, id);
    if (!row) {
      throw new Error(`agent not found: ${id}`);
    }
    const next = { ...row, ...patch };
    this.rows.set(id, next);
    return next;
  }

  delete(_orgId: string, id: string): void {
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
