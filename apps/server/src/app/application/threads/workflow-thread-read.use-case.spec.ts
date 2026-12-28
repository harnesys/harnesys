import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadForbidden } from '../../domain/thread/thread.error.ts';
import { ThreadHistoryPagePort } from '../../domain/thread/thread-history-page.port.ts';
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import { GetThreadEventUseCase } from './get-thread-event.use-case.ts';
import { GetThreadHistoryUseCase } from './get-thread-history.use-case.ts';
import { GetThreadSummaryUseCase } from './get-thread-summary.use-case.ts';
import { SyncThreadEventsUseCase } from './sync-thread-events.use-case.ts';
import { MemoryThreadMembers, MemoryThreads, memoryThread } from './thread.fakes.ts';
import { toThreadSummary } from './thread.helpers.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

const ORG = 'org-1';
const THREAD_ID = 'workflow-thread-1';
const READER: Principal = {
  kind: 'user',
  userId: 'user-1',
  orgId: ORG,
  capabilities: ['desk.read'],
  isHostAdmin: false,
};
const NO_READ: Principal = { ...READER, capabilities: [] };

function harness() {
  const threads = new MemoryThreads();
  const thread = threads.seed(
    memoryThread({ id: THREAD_ID, orgId: ORG, kind: 'workflow', visibility: 'org' }),
  );
  const members = new MemoryThreadMembers();
  const actors = new MemoryActorStore();
  actors.rows.set(`${ORG}:user:user-1`, {
    id: 'actor-user-1',
    orgId: ORG,
    kind: 'user',
    refId: 'user-1',
    displayName: 'Reader',
    handle: 'reader',
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
  const access = new ThreadAccessService(actors, members);
  const event = { type: 'user', text: 'step prompt', seq: 1, threadSeq: 1 } as SessionEvent;
  const history = Object.create(ThreadHistoryPagePort.prototype) as ThreadHistoryPagePort;
  history.waitingForProfileId = async () => undefined;
  history.listPage = async () => ({
    events: [event],
    minThreadSeq: 1,
    maxThreadSeq: 1,
    hasMoreBefore: false,
    hasMoreAfter: false,
    hiddenRunsBefore: null,
    firstUserThreadSeq: null,
    complete: true,
  });
  history.syncSlice = async () => ({ rows: [event], serverMax: 1, deletions: [] });
  history.listRange = async () => ({
    events: [],
    minThreadSeq: 0,
    maxThreadSeq: 0,
    hasMoreBefore: false,
    hasMoreAfter: false,
    hiddenRunsBefore: null,
    firstUserThreadSeq: null,
    complete: true,
  });
  history.listAround = async () => ({
    events: [event],
    minThreadSeq: 1,
    maxThreadSeq: 1,
    hasMoreBefore: false,
    hasMoreAfter: false,
    hiddenRunsBefore: null,
    firstUserThreadSeq: null,
    complete: true,
  });
  const assembler = Object.create(ThreadSummaryAssembler.prototype) as ThreadSummaryAssembler;
  assembler.execute = async ({ thread: current }) =>
    toThreadSummary({
      thread: current,
      members: [],
      participants: [],
      active: null,
      unread: false,
      lastSeenAt: null,
      mutedAt: null,
    });
  return { thread, access, history, assembler };
}

describe('workflow thread read use cases', () => {
  test('history, summary, event and sync are readable with desk.read', async () => {
    const { thread, access, history, assembler } = harness();
    const historyUseCase = new GetThreadHistoryUseCase(
      { findById: async () => thread } as never,
      history,
      assembler,
      access,
    );
    const summaryUseCase = new GetThreadSummaryUseCase(
      { findById: async () => thread } as never,
      history,
      assembler,
      access,
    );
    const eventUseCase = new GetThreadEventUseCase(
      { findById: async () => thread } as never,
      history,
      access,
    );
    const syncUseCase = new SyncThreadEventsUseCase(
      { findById: async () => thread } as never,
      history,
      assembler,
      access,
    );
    const page = await historyUseCase.execute({
      orgId: ORG,
      threadId: THREAD_ID,
      principal: READER,
    });
    expect(page.summary.id).toBe(THREAD_ID);
    expect(page.events).toHaveLength(1);
    const summary = await summaryUseCase.execute({
      orgId: ORG,
      threadId: THREAD_ID,
      principal: READER,
    });
    expect(summary.id).toBe(THREAD_ID);
    const event = await eventUseCase.execute({
      orgId: ORG,
      threadId: THREAD_ID,
      threadSeq: 1,
      principal: READER,
    });
    expect(event.event).toMatchObject({ threadSeq: 1 });
    const sync = await syncUseCase.execute({
      orgId: ORG,
      threadId: THREAD_ID,
      afterThreadSeq: 0,
      principal: READER,
    });
    expect(sync.summary.id).toBe(THREAD_ID);
  });

  test('read use cases reject principals without desk.read', async () => {
    const { thread, access, history, assembler } = harness();
    const historyUseCase = new GetThreadHistoryUseCase(
      { findById: async () => thread } as never,
      history,
      assembler,
      access,
    );
    const summaryUseCase = new GetThreadSummaryUseCase(
      { findById: async () => thread } as never,
      history,
      assembler,
      access,
    );
    const eventUseCase = new GetThreadEventUseCase(
      { findById: async () => thread } as never,
      history,
      access,
    );
    const syncUseCase = new SyncThreadEventsUseCase(
      { findById: async () => thread } as never,
      history,
      assembler,
      access,
    );
    await expect(
      historyUseCase.execute({ orgId: ORG, threadId: THREAD_ID, principal: NO_READ }),
    ).rejects.toBeInstanceOf(ThreadForbidden);
    await expect(
      summaryUseCase.execute({ orgId: ORG, threadId: THREAD_ID, principal: NO_READ }),
    ).rejects.toBeInstanceOf(ThreadForbidden);
    await expect(
      eventUseCase.execute({
        orgId: ORG,
        threadId: THREAD_ID,
        threadSeq: 1,
        principal: NO_READ,
      }),
    ).rejects.toBeInstanceOf(ThreadForbidden);
    await expect(
      syncUseCase.execute({
        orgId: ORG,
        threadId: THREAD_ID,
        afterThreadSeq: 0,
        principal: NO_READ,
      }),
    ).rejects.toBeInstanceOf(ThreadForbidden);
  });
});
