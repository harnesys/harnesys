import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';

export class FakeAgents extends AgentRegistryPort {
  private readonly records = new Map<string, AgentRecord>();

  add(orgId: string, id: string, name = `Agent ${id}`): AgentRecord {
    const now = new Date().toISOString();
    const record: AgentRecord = {
      id,
      orgId,
      name,
      role: 'worker',
      instructions: '',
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
      config: {},
      hooks: [],
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(`${orgId}:${id}`, record);
    return record;
  }

  override async list(orgId: string): Promise<AgentRecord[]> {
    return [...this.records.values()].filter((record) => record.orgId === orgId);
  }

  override async findById(orgId: string, id: string): Promise<AgentRecord | undefined> {
    return this.records.get(`${orgId}:${id}`);
  }

  override async findByName(orgId: string, name: string): Promise<AgentRecord | undefined> {
    return [...this.records.values()].find(
      (record) => record.orgId === orgId && record.name === name,
    );
  }

  override async insert(rec: AgentRecord): Promise<AgentRecord> {
    this.records.set(`${rec.orgId}:${rec.id}`, rec);
    return rec;
  }

  override async update(
    orgId: string,
    id: string,
    patch: Partial<AgentRecord>,
  ): Promise<AgentRecord> {
    const current = this.records.get(`${orgId}:${id}`);
    if (current === undefined) {
      throw new Error(`agent not found: ${id}`);
    }
    const next = { ...current, ...patch } as AgentRecord;
    this.records.set(`${orgId}:${id}`, next);
    return next;
  }

  override async delete(orgId: string, id: string): Promise<void> {
    this.records.delete(`${orgId}:${id}`);
  }
}
