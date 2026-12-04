import type {
  ThreadActiveRun,
  ThreadInsert,
  ThreadMemberInsert,
  ThreadMemberRecord,
  ThreadMemberRole,
  ThreadParticipantRecord,
  ThreadParticipantRole,
  ThreadPatch,
  ThreadRecord,
} from '../../domain/thread/thread.ts';
import { toThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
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
    visibility: 'org',
    dmKey: null,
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

  async findByDmKey(): Promise<ThreadRecord | undefined> {
    return undefined;
  }

  async findLatestChatWithAgent(): Promise<ThreadRecord | undefined> {
    return undefined;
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

  async lockForDeletion(): Promise<void> {}
}

export class MemoryThreadMembers extends ThreadMemberRepositoryPort {
  private readonly rows = new Map<string, Map<string, ThreadMemberRecord>>();

  async listByThread(orgId: string, threadId: string): Promise<ThreadMemberRecord[]> {
    return [...(this.rows.get(`${orgId}:${threadId}`)?.values() ?? [])];
  }

  async listByThreads(orgId: string, threadIds: string[]): Promise<ThreadMemberRecord[]> {
    return threadIds.flatMap((threadId) => [
      ...(this.rows.get(`${orgId}:${threadId}`)?.values() ?? []),
    ]);
  }

  async listThreadIdsByActor(orgId: string, actorId: string): Promise<string[]> {
    return [...this.rows.entries()]
      .filter(([key, members]) => key.startsWith(`${orgId}:`) && members.has(actorId))
      .map(([key]) => key.slice(orgId.length + 1));
  }

  async find(
    orgId: string,
    threadId: string,
    actorId: string,
  ): Promise<ThreadMemberRecord | undefined> {
    return this.rows.get(`${orgId}:${threadId}`)?.get(actorId);
  }

  async ensure(rec: ThreadMemberInsert): Promise<ThreadMemberRecord> {
    const key = `${rec.orgId}:${rec.threadId}`;
    const members = this.rows.get(key) ?? new Map<string, ThreadMemberRecord>();
    const existing = members.get(rec.actorId);
    if (existing) {
      return existing;
    }
    const record: ThreadMemberRecord = {
      orgId: rec.orgId,
      threadId: rec.threadId,
      actorId: rec.actorId,
      role: rec.role,
      joinedAt: rec.joinedAt,
    };
    members.set(rec.actorId, record);
    this.rows.set(key, members);
    return record;
  }

  async setRole(
    orgId: string,
    threadId: string,
    actorId: string,
    role: ThreadMemberRole,
  ): Promise<ThreadMemberRecord> {
    const current = await this.find(orgId, threadId, actorId);
    if (current === undefined) {
      throw new Error(`thread member not found: ${threadId}:${actorId}`);
    }
    current.role = role;
    return current;
  }

  async remove(orgId: string, threadId: string, actorId: string): Promise<void> {
    this.rows.get(`${orgId}:${threadId}`)?.delete(actorId);
  }
}

export class StubThreadParticipants extends ThreadParticipantRepositoryPort {
  async listByThread(): Promise<ThreadParticipantRecord[]> {
    return [];
  }

  async listByThreads(): Promise<ThreadParticipantRecord[]> {
    return [];
  }

  async findById(): Promise<ThreadParticipantRecord | undefined> {
    return undefined;
  }

  async findByUserId(): Promise<ThreadParticipantRecord | undefined> {
    return undefined;
  }

  async ensure(): Promise<ThreadParticipantRecord> {
    throw new Error('not used');
  }

  async setRole(
    _orgId: string,
    _threadId: string,
    _id: string,
    _role: ThreadParticipantRole,
  ): Promise<void> {
    throw new Error('not used');
  }

  async touchSeen(): Promise<void> {}

  async remove(): Promise<void> {}
}

export class FakeThreads extends ThreadRepositoryPort {
  readonly items = new Map<string, ThreadRecord>();

  async findByDmKey(): Promise<ThreadRecord | undefined> {
    return undefined;
  }

  async findLatestChatWithAgent(): Promise<ThreadRecord | undefined> {
    return undefined;
  }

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

  async lockForDeletion(): Promise<void> {}
}
