import { describe, expect, test } from 'bun:test';
import type { ActorKind } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import type {
  ThreadMessageRatingRecord,
  ThreadMessageRatingUpsert,
} from '../../domain/thread/thread-message-rating.ts';
import { ThreadMessageRatingRepositoryPort } from '../../domain/thread/thread-message-rating-repository.port.ts';
import { DeleteThreadMessageRatingUseCase } from './delete-thread-message-rating.use-case.ts';
import { ListThreadMessageRatingsUseCase } from './list-thread-message-ratings.use-case.ts';
import { SetThreadMessageRatingUseCase } from './set-thread-message-rating.use-case.ts';
import { MemoryThreads, memoryThread } from './thread.fakes.ts';
import { ThreadAccessService } from './thread-access.service.ts';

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
  async listByThread() {
    return [];
  }
  async listByThreads() {
    return [];
  }
  async listThreadIdsByActor() {
    return [];
  }
  async find() {
    return undefined;
  }
  async ensure(): Promise<never> {
    throw new Error('not used');
  }
  async setRole(): Promise<never> {
    throw new Error('not used');
  }
  async remove(): Promise<void> {}
}

class MemoryRatings extends ThreadMessageRatingRepositoryPort {
  readonly rows = new Map<string, ThreadMessageRatingRecord>();
  readonly events = new Map<number, string>();

  async listByActor(orgId: string, threadId: string, actorId: string) {
    return [...this.rows.values()]
      .filter((row) => row.orgId === orgId && row.threadId === threadId && row.actorId === actorId)
      .sort((left, right) => left.threadSeq - right.threadSeq);
  }

  async listByThread(orgId: string, threadId: string) {
    return [...this.rows.values()].filter(
      (row) => row.orgId === orgId && row.threadId === threadId,
    );
  }

  async findMessages(_orgId: string, _threadId: string, threadSeqs: readonly number[]) {
    return threadSeqs
      .filter((threadSeq) => this.events.has(threadSeq))
      .map((threadSeq) => ({
        threadSeq,
        type: this.events.get(threadSeq) ?? '',
      }));
  }

  async findEventType(_orgId: string, _threadId: string, threadSeq: number) {
    return this.events.get(threadSeq) ?? null;
  }

  async upsert(input: ThreadMessageRatingUpsert) {
    const key = `${input.threadId}:${input.threadSeq}:${input.actorId}`;
    const existing = this.rows.get(key);
    const record: ThreadMessageRatingRecord = {
      orgId: input.orgId,
      threadId: input.threadId,
      threadSeq: input.threadSeq,
      actorId: input.actorId,
      value: input.value,
      createdAt: existing?.createdAt ?? input.at,
      updatedAt: input.at,
    };
    this.rows.set(key, record);
    return record;
  }

  async delete(
    orgId: string,
    threadId: string,
    threadSeq: number,
    actorId: string,
  ): Promise<boolean> {
    const key = `${threadId}:${threadSeq}:${actorId}`;
    const row = this.rows.get(key);
    if (row?.orgId !== orgId) {
      return false;
    }
    this.rows.delete(key);
    return true;
  }
}

function build() {
  const actors = Object.create(ActorDirectoryPort.prototype) as ActorDirectoryPort;
  const rows = [actor('alice', 'user'), actor('bob', 'user')];
  actors.findById = async (_orgId, id) => rows.find((row) => row.id === id) ?? null;
  actors.findByRef = async (_orgId, kind, refId) =>
    rows.find((row) => row.kind === kind && row.refId === refId) ?? null;
  actors.listAll = async () => rows;
  const threads = new MemoryThreads();
  threads.seed(memoryThread({ id: THREAD, kind: 'chat', visibility: 'org' }));
  const ratings = new MemoryRatings();
  ratings.events.set(5, 'model.usage');
  ratings.events.set(6, 'user');
  const access = new ThreadAccessService(actors, new EmptyMembers());
  return {
    ratings,
    list: new ListThreadMessageRatingsUseCase(threads, ratings, access),
    set: new SetThreadMessageRatingUseCase(threads, ratings, access),
    remove: new DeleteThreadMessageRatingUseCase(threads, ratings, access),
  };
}

const ALICE: Principal = {
  kind: 'user',
  userId: 'alice',
  orgId: ORG,
  capabilities: ['desk.read', 'desk.write'],
  isHostAdmin: false,
};
const BOB: Principal = {
  kind: 'user',
  userId: 'bob',
  orgId: ORG,
  capabilities: ['desk.read', 'desk.write'],
  isHostAdmin: false,
};

describe('thread message ratings', () => {
  test('stores like as 1, dislike as 0, overwrites and toggles off per actor', async () => {
    const { list, set, remove } = build();
    const liked = await set.execute({
      orgId: ORG,
      threadId: THREAD,
      threadSeq: 5,
      value: 1,
      principal: ALICE,
    });
    expect(liked.value).toBe(1);
    const disliked = await set.execute({
      orgId: ORG,
      threadId: THREAD,
      threadSeq: 5,
      value: 0,
      principal: ALICE,
    });
    expect(disliked.value).toBe(0);
    await set.execute({ orgId: ORG, threadId: THREAD, threadSeq: 5, value: 1, principal: BOB });

    expect((await list.execute({ orgId: ORG, threadId: THREAD, principal: ALICE })).items).toEqual([
      { threadSeq: 5, value: 0, updatedAt: disliked.updatedAt },
    ]);
    expect(
      (await list.execute({ orgId: ORG, threadId: THREAD, principal: BOB })).items,
    ).toHaveLength(1);

    await remove.execute({ orgId: ORG, threadId: THREAD, threadSeq: 5, principal: ALICE });
    expect((await list.execute({ orgId: ORG, threadId: THREAD, principal: ALICE })).items).toEqual(
      [],
    );
    expect(
      (await list.execute({ orgId: ORG, threadId: THREAD, principal: BOB })).items,
    ).toHaveLength(1);
  });

  test('rejects user messages and missing events', async () => {
    const { set } = build();
    await expect(
      set.execute({ orgId: ORG, threadId: THREAD, threadSeq: 6, value: 1, principal: ALICE }),
    ).rejects.toThrow('only agent messages can be rated');
    await expect(
      set.execute({ orgId: ORG, threadId: THREAD, threadSeq: 99, value: 1, principal: ALICE }),
    ).rejects.toThrow('message not found');
  });
});
