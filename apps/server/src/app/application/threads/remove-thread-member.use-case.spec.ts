import { describe, expect, test } from 'bun:test';
import type { ActorKind, ActorStatus } from '@harnesys/contracts';
import type { ActorRecord, ActorSyncInput } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadForbidden, ThreadMemberInvalid } from '../../domain/thread/thread.error.ts';
import type {
  ThreadActiveRun,
  ThreadMemberInsert,
  ThreadMemberRecord,
  ThreadMemberRole,
  ThreadRecord,
} from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { RemoveThreadMemberUseCase } from './remove-thread-member.use-case.ts';
import { memoryThread } from './thread.fakes.ts';
import { toThreadSummary } from './thread.helpers.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

const ORG = 'org-1';

class MemoryMembers extends ThreadMemberRepositoryPort {
  readonly rows: ThreadMemberRecord[] = [];

  async listByThread(_orgId: string, threadId: string): Promise<ThreadMemberRecord[]> {
    return this.rows.filter((row) => row.threadId === threadId);
  }
  async listByThreads(_orgId: string, threadIds: string[]): Promise<ThreadMemberRecord[]> {
    return this.rows.filter((row) => threadIds.includes(row.threadId));
  }
  async listThreadIdsByActor(orgId: string, actorId: string): Promise<string[]> {
    return this.rows
      .filter((row) => row.orgId === orgId && row.actorId === actorId)
      .map((row) => row.threadId);
  }
  async find(
    orgId: string,
    threadId: string,
    actorId: string,
  ): Promise<ThreadMemberRecord | undefined> {
    return this.rows.find(
      (row) => row.orgId === orgId && row.threadId === threadId && row.actorId === actorId,
    );
  }
  async ensure(rec: ThreadMemberInsert): Promise<ThreadMemberRecord> {
    const existing = await this.find(rec.orgId, rec.threadId, rec.actorId);
    if (existing) {
      return existing;
    }
    this.rows.push(rec);
    return rec;
  }
  async setRole(
    _orgId: string,
    threadId: string,
    actorId: string,
    role: ThreadMemberRole,
  ): Promise<ThreadMemberRecord> {
    const row = this.rows.find((item) => item.threadId === threadId && item.actorId === actorId);
    if (!row) {
      throw new Error('missing member');
    }
    row.role = role;
    return row;
  }
  async remove(_orgId: string, threadId: string, actorId: string): Promise<void> {
    const index = this.rows.findIndex(
      (row) => row.threadId === threadId && row.actorId === actorId,
    );
    if (index >= 0) {
      this.rows.splice(index, 1);
    }
  }
}

class FakeActors extends ActorDirectoryPort {
  readonly rows: ActorRecord[] = [];

  seed(id: string, kind: ActorKind, joinedAt: string): void {
    this.rows.push({
      id,
      orgId: ORG,
      kind,
      refId: kind === 'user' ? id : `${kind}-${id}`,
      displayName: id,
      handle: null,
      avatar: null,
      color: null,
      status: 'active' as ActorStatus,
      listed: true,
      lastSeenAt: null,
      createdAt: joinedAt,
      updatedAt: joinedAt,
    });
  }
  async findById(orgId: string, actorId: string): Promise<ActorRecord | null> {
    return this.rows.find((row) => row.orgId === orgId && row.id === actorId) ?? null;
  }
  async findByRef(orgId: string, kind: ActorKind, refId: string): Promise<ActorRecord | null> {
    return (
      this.rows.find((row) => row.orgId === orgId && row.kind === kind && row.refId === refId) ??
      null
    );
  }
  async list(_orgId: string): Promise<ActorRecord[]> {
    return this.rows;
  }
  async listAll(orgId: string): Promise<ActorRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }
  async listUnitsByActorIds(): Promise<never[]> {
    return [];
  }
  async listAgentOwners(): Promise<never[]> {
    return [];
  }
  async create(_input: ActorSyncInput): Promise<ActorRecord> {
    throw new Error('not used');
  }
  async update(): Promise<ActorRecord | null> {
    return null;
  }
  async markSeen(): Promise<void> {}
}

class FakeThreads extends ThreadRepositoryPort {
  private readonly thread: ThreadRecord;
  constructor(thread: ThreadRecord) {
    super();
    this.thread = thread;
  }
  async listByOrg(): Promise<ThreadRecord[]> {
    return [this.thread];
  }
  async listActiveRuns(): Promise<ThreadActiveRun[]> {
    return [];
  }
  async findActiveRun(): Promise<ThreadActiveRun | undefined> {
    return undefined;
  }
  async findById(): Promise<ThreadRecord | undefined> {
    return this.thread;
  }
  async findByDmKey(): Promise<ThreadRecord | undefined> {
    return undefined;
  }
  async findLatestChatWithAgent(): Promise<ThreadRecord | undefined> {
    return undefined;
  }
  async insert(): Promise<ThreadRecord> {
    return this.thread;
  }
  async patch(): Promise<ThreadRecord> {
    return this.thread;
  }
  async updateTitle(): Promise<ThreadRecord> {
    return this.thread;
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
  async threadHasRuns(): Promise<boolean> {
    return false;
  }

  async lockForDeletion(): Promise<void> {}
}

const USER: Principal = {
  kind: 'user',
  userId: 'admin',
  orgId: ORG,
  capabilities: ['desk.read', 'desk.write', 'member.manage'],
  isHostAdmin: false,
};

function stubAssembler(): ThreadSummaryAssembler {
  const stub = Object.create(ThreadSummaryAssembler.prototype) as ThreadSummaryAssembler;
  stub.execute = async ({ thread }) =>
    toThreadSummary({
      thread,
      members: [],
      participants: [],
      active: null,
      unread: false,
    });
  return stub;
}

function stubNotifier(): ThreadBroadcastNotifier {
  const stub = Object.create(ThreadBroadcastNotifier.prototype) as ThreadBroadcastNotifier;
  stub.publishThread = async () => {};
  stub.publishSummary = async () => {};
  stub.publishRemoved = () => {};
  return stub;
}

function build(visibility: 'org' | 'members' = 'org') {
  const members = new MemoryMembers();
  const actors = new FakeActors();
  actors.seed('admin', 'user', '2025-01-01T00:00:00.000Z');
  actors.seed('owner', 'user', '2025-01-02T00:00:00.000Z');
  actors.seed('older', 'user', '2025-01-03T00:00:00.000Z');
  actors.seed('newer', 'user', '2025-01-04T00:00:00.000Z');
  const thread = memoryThread({ id: 'thread-1', kind: 'group', visibility });
  const access = new ThreadAccessService(actors, members);
  const audience = Object.create(ThreadAudienceResolver.prototype) as ThreadAudienceResolver;
  audience.invalidate = () => {};
  const useCase = new RemoveThreadMemberUseCase(
    new FakeThreads(thread),
    members,
    actors,
    access,
    stubAssembler(),
    audience,
    stubNotifier(),
  );
  return { members, useCase, access, actors };
}

describe('RemoveThreadMemberUseCase owner rules', () => {
  test('a non-member cannot manage a private thread', async () => {
    const { members, useCase } = build('members');
    await members.ensure({
      orgId: ORG,
      threadId: 'thread-1',
      actorId: 'owner',
      role: 'owner',
      joinedAt: '2025-01-02T00:00:00.000Z',
    });
    await expect(
      useCase.execute({
        orgId: ORG,
        threadId: 'thread-1',
        actorId: 'owner',
        principal: USER,
      }),
    ).rejects.toThrow(ThreadForbidden);
  });

  test('the last owner cannot leave without a transfer', async () => {
    const { members, useCase } = build();
    await members.ensure({
      orgId: ORG,
      threadId: 'thread-1',
      actorId: 'owner',
      role: 'owner',
      joinedAt: '2025-01-02T00:00:00.000Z',
    });
    const ownerPrincipal: Principal = {
      kind: 'user',
      userId: 'owner',
      orgId: ORG,
      capabilities: ['desk.read'],
      isHostAdmin: false,
    };
    await expect(
      useCase.execute({
        orgId: ORG,
        threadId: 'thread-1',
        actorId: 'owner',
        principal: ownerPrincipal,
      }),
    ).rejects.toThrow(ThreadMemberInvalid);
    expect(await members.listByThread(ORG, 'thread-1')).toHaveLength(1);
  });

  test('an owner can leave when another owner remains', async () => {
    const { members, useCase, access, actors } = build();
    for (const actorId of ['owner', 'older']) {
      await members.ensure({
        orgId: ORG,
        threadId: 'thread-1',
        actorId,
        role: 'owner',
        joinedAt: '2025-01-02T00:00:00.000Z',
      });
    }
    const ownerPrincipal: Principal = {
      kind: 'user',
      userId: 'owner',
      orgId: ORG,
      capabilities: ['desk.read'],
      isHostAdmin: false,
    };
    expect(await actors.findByRef(ORG, 'user', 'owner')).not.toBeNull();
    expect((await access.resolveUserActor(ORG, ownerPrincipal))?.id).toBe('owner');
    await useCase.execute({
      orgId: ORG,
      threadId: 'thread-1',
      actorId: 'owner',
      principal: ownerPrincipal,
    });
    const rows = await members.listByThread(ORG, 'thread-1');
    expect(rows.map((row) => [row.actorId, row.role])).toEqual([['older', 'owner']]);
  });

  test('owner departure promotes the oldest active member', async () => {
    const { members, useCase } = build();
    await members.ensure({
      orgId: ORG,
      threadId: 'thread-1',
      actorId: 'owner',
      role: 'owner',
      joinedAt: '2025-01-02T00:00:00.000Z',
    });
    await members.ensure({
      orgId: ORG,
      threadId: 'thread-1',
      actorId: 'newer',
      role: 'member',
      joinedAt: '2025-01-04T00:00:00.000Z',
    });
    await members.ensure({
      orgId: ORG,
      threadId: 'thread-1',
      actorId: 'older',
      role: 'member',
      joinedAt: '2025-01-03T00:00:00.000Z',
    });
    await useCase.execute({
      orgId: ORG,
      threadId: 'thread-1',
      actorId: 'owner',
      principal: USER,
    });
    const rows = await members.listByThread(ORG, 'thread-1');
    expect(rows.map((row) => [row.actorId, row.role])).toEqual([
      ['newer', 'member'],
      ['older', 'owner'],
    ]);
  });
});
