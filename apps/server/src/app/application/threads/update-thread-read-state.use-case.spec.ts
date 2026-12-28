import { describe, expect, test } from 'bun:test';
import type { ActorKind } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import type {
  ThreadMemberInsert,
  ThreadMemberRecord,
  ThreadMemberRole,
  ThreadReadStateRecord,
} from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import { MemoryThreads, memoryThread } from './thread.fakes.ts';
import { toThreadSummary, unreadOf } from './thread.helpers.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';
import { UpdateThreadReadStateUseCase } from './update-thread-read-state.use-case.ts';

const ORG = 'org-1';
const THREAD = 'thread-1';

function actor(id: string, kind: ActorKind): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind,
    refId: id,
    displayName: id,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

class EmptyMembers extends ThreadMemberRepositoryPort {
  async listByThread(): Promise<ThreadMemberRecord[]> {
    return [];
  }
  async listByThreads(): Promise<ThreadMemberRecord[]> {
    return [];
  }
  async listThreadIdsByActor(): Promise<string[]> {
    return [];
  }
  async find(): Promise<ThreadMemberRecord | undefined> {
    return undefined;
  }
  async ensure(_rec: ThreadMemberInsert): Promise<ThreadMemberRecord> {
    throw new Error('not used');
  }
  async setRole(
    _orgId: string,
    _threadId: string,
    _actorId: string,
    _role: ThreadMemberRole,
  ): Promise<ThreadMemberRecord> {
    throw new Error('not used');
  }
  async remove(): Promise<void> {}
}

class MemoryReadStates extends ThreadReadStateRepositoryPort {
  readonly rows = new Map<string, ThreadReadStateRecord>();

  async find(
    _orgId: string,
    threadId: string,
    actorId: string,
  ): Promise<ThreadReadStateRecord | undefined> {
    return this.rows.get(`${threadId}:${actorId}`);
  }
  async listByThreads(): Promise<ThreadReadStateRecord[]> {
    return [...this.rows.values()];
  }
  async markRead(
    orgId: string,
    threadId: string,
    actorId: string,
    at: string,
  ): Promise<ThreadReadStateRecord> {
    const row = { orgId, threadId, actorId, lastSeenAt: at, mutedAt: null };
    this.rows.set(`${threadId}:${actorId}`, row);
    return row;
  }
  async setMuted(
    orgId: string,
    threadId: string,
    actorId: string,
    mutedAt: string | null,
  ): Promise<ThreadReadStateRecord> {
    const current = await this.find(orgId, threadId, actorId);
    const row = {
      orgId,
      threadId,
      actorId,
      lastSeenAt: current?.lastSeenAt ?? '2026-01-01T00:00:00.000Z',
      mutedAt,
    };
    this.rows.set(`${threadId}:${actorId}`, row);
    return row;
  }
}

function build(readers: string[]) {
  const actors = Object.create(ActorDirectoryPort.prototype) as ActorDirectoryPort;
  const rows = readers.map((id) => actor(id, 'user'));
  actors.findById = async (_orgId, id) => rows.find((row) => row.id === id) ?? null;
  actors.findByRef = async (_orgId, kind, refId) =>
    rows.find((row) => row.kind === kind && row.refId === refId) ?? null;
  actors.listAll = async () => rows;
  const members = new EmptyMembers();
  const readStates = new MemoryReadStates();
  const thread = memoryThread({ id: THREAD, kind: 'group', visibility: 'org' });
  const threads = new MemoryThreads();
  threads.seed(thread);
  const assembler = Object.create(ThreadSummaryAssembler.prototype) as ThreadSummaryAssembler;
  assembler.execute = async ({ thread: current, actorId }) => {
    const readState =
      actorId === undefined ? undefined : await readStates.find(ORG, current.id, actorId);
    return toThreadSummary({
      thread: current,
      members: [],
      participants: [],
      active: null,
      unread: unreadOf({ thread: current, readState, actorCreatedAt: '2026-01-01T00:00:00.000Z' }),
      lastSeenAt: readState?.lastSeenAt ?? null,
      mutedAt: readState?.mutedAt ?? null,
    });
  };
  const useCase = new UpdateThreadReadStateUseCase(
    threads,
    readStates,
    new ThreadAccessService(actors, members),
    assembler,
  );
  return { useCase, readStates };
}

const READER: Principal = {
  kind: 'user',
  userId: 'reader',
  orgId: ORG,
  capabilities: ['desk.read'],
  isHostAdmin: false,
};
const OTHER: Principal = {
  kind: 'user',
  userId: 'other',
  orgId: ORG,
  capabilities: ['desk.read'],
  isHostAdmin: false,
};

describe('UpdateThreadReadStateUseCase on an org thread', () => {
  test('a non-member can mute and unread is suppressed for that actor only', async () => {
    const { useCase, readStates } = build(['reader', 'other']);
    const summary = await useCase.execute({
      orgId: ORG,
      threadId: THREAD,
      principal: READER,
      body: { muted: true },
    });
    expect(summary.mutedAt).not.toBeNull();
    expect(await readStates.find(ORG, THREAD, 'reader')).toMatchObject({
      mutedAt: summary.mutedAt,
    });
    expect(await readStates.find(ORG, THREAD, 'other')).toBeUndefined();

    const otherSummary = await useCase.execute({
      orgId: ORG,
      threadId: THREAD,
      principal: OTHER,
      body: { read: true },
    });
    expect(otherSummary.mutedAt).toBeNull();
    expect(otherSummary.lastSeenAt).not.toBeNull();
    expect((await readStates.find(ORG, THREAD, 'reader'))?.mutedAt).toBe(summary.mutedAt);
  });
});
