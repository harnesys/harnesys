import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type {
  ThreadActiveRun,
  ThreadAgentRecord,
  ThreadInsert,
  ThreadParticipantRecord,
  ThreadParticipantRole,
  ThreadPatch,
  ThreadRecord,
} from '../../domain/thread/thread.ts';
import { toThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadAgentRepositoryPort } from '../../domain/thread/thread-agent-repository.port.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';

export function memoryThread(
  overrides: Partial<ThreadRecord> & Pick<ThreadRecord, 'id'>,
): ThreadRecord {
  const now = new Date().toISOString();
  return {
    orgId: 'org-1',
    title: 'test',
    kind: 'chat',
    autoReplyAgentId: null,
    policy: { version: 1 },
    lastThreadSeq: 0,
    conversationCount: 0,
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: {},
    runProfileId: null,
    runDirectory: null,
    createdAt: now,
    updatedAt: now,
    lastReadAt: now,
    ...overrides,
    workspaceRef: overrides.workspaceRef ?? null,
  };
}

export class MemoryThreads extends ThreadRepositoryPort {
  readonly rows = new Map<string, ThreadRecord>();

  seed(record: ThreadRecord): ThreadRecord {
    this.rows.set(record.id, record);
    return record;
  }

  async listByOrg(orgId: string): Promise<ThreadRecord[]> {
    return [...this.rows.values()].filter((row) => row.orgId === orgId);
  }

  async listActiveRuns(): Promise<ThreadActiveRun[]> {
    return [];
  }

  async findActiveRun(): Promise<ThreadActiveRun | undefined> {
    return undefined;
  }

  async findById(orgId: string, id: string): Promise<ThreadRecord | undefined> {
    const row = this.rows.get(id);
    return row?.orgId === orgId ? row : undefined;
  }

  async insert(rec: ThreadInsert): Promise<ThreadRecord> {
    return this.seed(toThreadRecord(rec));
  }

  async patch(orgId: string, id: string, patch: ThreadPatch): Promise<ThreadRecord> {
    const row = await this.findById(orgId, id);
    if (!row) {
      throw new Error(`thread not found: ${id}`);
    }
    const next = { ...row, ...patch, updatedAt: new Date().toISOString() };
    this.rows.set(id, next);
    return next;
  }

  async markRead(orgId: string, id: string, at: string): Promise<ThreadRecord> {
    return this.patch(orgId, id, { lastReadAt: at });
  }

  async updateTitle(orgId: string, id: string, title: string): Promise<ThreadRecord> {
    return this.patch(orgId, id, { title });
  }

  async touch(): Promise<void> {}

  async delete(orgId: string, id: string): Promise<void> {
    if (await this.findById(orgId, id)) {
      this.rows.delete(id);
    }
  }

  async deleteByAgent(): Promise<void> {}

  async listByIssue(): Promise<ThreadRecord[]> {
    return [];
  }

  async findByIssueAndAgent(): Promise<ThreadRecord | undefined> {
    return undefined;
  }

  async threadIdsWithRuns(): Promise<Set<string>> {
    return new Set();
  }

  async threadHasRuns(_orgId: string, threadId: string): Promise<boolean> {
    return (await this.threadIdsWithRuns()).has(threadId);
  }
}

export class MemoryThreadMembers extends ThreadAgentRepositoryPort {
  private readonly rows = new Map<string, Map<string, ThreadAgentRecord>>();

  listByThread(_orgId: string, threadId: string): ThreadAgentRecord[] {
    return [...(this.rows.get(threadId)?.values() ?? [])];
  }

  listByThreads(_orgId: string, threadIds: string[]): ThreadAgentRecord[] {
    return threadIds.flatMap((threadId) => this.listByThread(_orgId, threadId));
  }

  ensure(_orgId: string, threadId: string, agentId: string): ThreadAgentRecord {
    const members = this.rows.get(threadId) ?? new Map<string, ThreadAgentRecord>();
    const existing = members.get(agentId);
    if (existing) {
      return existing;
    }
    const record = { threadId, agentId, createdAt: new Date().toISOString() };
    members.set(agentId, record);
    this.rows.set(threadId, members);
    return record;
  }

  remove(_orgId: string, threadId: string, agentId: string): void {
    this.rows.get(threadId)?.delete(agentId);
  }

  listThreadIdsByAgent(_orgId: string, agentId: string): string[] {
    return [...this.rows.entries()]
      .filter(([, members]) => members.has(agentId))
      .map(([threadId]) => threadId);
  }
}

export class StubThreadParticipants extends ThreadParticipantRepositoryPort {
  listByThread(): ThreadParticipantRecord[] {
    return [];
  }

  findById(): ThreadParticipantRecord | undefined {
    return undefined;
  }

  findByUserId(): ThreadParticipantRecord | undefined {
    return undefined;
  }

  ensure(): ThreadParticipantRecord {
    throw new Error('not used');
  }

  setRole(_orgId: string, _threadId: string, _id: string, _role: ThreadParticipantRole): void {
    throw new Error('not used');
  }

  touchSeen(): void {}

  remove(): void {}
}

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

export class FakeThreads extends ThreadRepositoryPort {
  readonly items = new Map<string, ThreadRecord>();

  async listByOrg(): Promise<ThreadRecord[]> {
    return [...this.items.values()];
  }

  async listActiveRuns(): Promise<ThreadActiveRun[]> {
    return [];
  }

  async findActiveRun(): Promise<ThreadActiveRun | undefined> {
    return undefined;
  }

  async findById(_orgId: string, id: string): Promise<ThreadRecord | undefined> {
    return this.items.get(id);
  }

  async insert(rec: ThreadInsert): Promise<ThreadRecord> {
    const thread = toThreadRecord(rec);
    this.items.set(rec.id, thread);
    return thread;
  }

  async patch(_orgId: string, id: string, patch: ThreadPatch): Promise<ThreadRecord> {
    const current = this.items.get(id);
    if (!current) {
      throw new Error(`thread not found: ${id}`);
    }
    const next = { ...current, ...patch };
    this.items.set(id, next);
    return next;
  }

  async markRead(): Promise<ThreadRecord> {
    throw new Error('not implemented');
  }

  async updateTitle(): Promise<ThreadRecord> {
    throw new Error('not implemented');
  }

  async touch(): Promise<void> {}

  async delete(): Promise<void> {}

  async deleteByAgent(): Promise<void> {}

  async listByIssue(): Promise<ThreadRecord[]> {
    return [];
  }

  async findByIssueAndAgent(): Promise<ThreadRecord | undefined> {
    return undefined;
  }

  async threadIdsWithRuns(): Promise<Set<string>> {
    return new Set();
  }

  async threadHasRuns(_orgId: string, threadId: string): Promise<boolean> {
    return (await this.threadIdsWithRuns()).has(threadId);
  }
}

export class FakeThreadAgents implements ThreadAgentRepositoryPort {
  readonly items: ThreadAgentRecord[] = [];

  listByThread(_orgId: string, threadId: string): ThreadAgentRecord[] {
    return this.items.filter((record) => record.threadId === threadId);
  }

  listByThreads(_orgId: string, threadIds: string[]): ThreadAgentRecord[] {
    return this.items.filter((record) => threadIds.includes(record.threadId));
  }

  ensure(_orgId: string, threadId: string, agentId: string): ThreadAgentRecord {
    const found = this.items.find((record) => record.threadId === threadId);
    if (found) {
      return found;
    }
    const record = { threadId, agentId, createdAt: new Date().toISOString() };
    this.items.push(record);
    return record;
  }

  remove(_orgId: string, threadId: string, agentId: string): void {
    const index = this.items.findIndex(
      (record) => record.threadId === threadId && record.agentId === agentId,
    );
    if (index >= 0) {
      this.items.splice(index, 1);
    }
  }

  listThreadIdsByAgent(_orgId: string, agentId: string): string[] {
    return this.items
      .filter((record) => record.agentId === agentId)
      .map((record) => record.threadId);
  }
}
