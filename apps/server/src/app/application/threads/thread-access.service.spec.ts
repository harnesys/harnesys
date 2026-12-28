import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import type { Principal } from '../../domain/identity/principal.ts';
import { AttachmentRepositoryPort } from '../../domain/thread/attachment-repository.port.ts';
import { ThreadForbidden } from '../../domain/thread/thread.error.ts';
import { ThreadHistoryPagePort } from '../../domain/thread/thread-history-page.port.ts';
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import { DeleteThreadUseCase } from './delete-thread.use-case.ts';
import { GetThreadEventUseCase } from './get-thread-event.use-case.ts';
import { ListThreadAttachmentsUseCase } from './list-thread-attachments.use-case.ts';
import { RemoveThreadMemberUseCase } from './remove-thread-member.use-case.ts';
import { MemoryThreadMembers, MemoryThreads, memoryThread } from './thread.fakes.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { UpdateThreadBindingUseCase } from './update-thread-binding.use-case.ts';

const ORG = 'org-1';
const THREAD = 'thread-1';
const PRINCIPAL: Principal = {
  kind: 'user',
  userId: 'user-1',
  orgId: ORG,
  capabilities: ['desk.read', 'desk.write'],
  isHostAdmin: false,
};

async function harness() {
  const threads = new MemoryThreads();
  threads.seed(memoryThread({ id: THREAD, orgId: ORG, kind: 'chat', visibility: 'members' }));
  const members = new MemoryThreadMembers();
  const actors = new MemoryActorStore();
  const now = '2026-01-01T00:00:00.000Z';
  actors.rows.set(`${ORG}:user:user-1`, {
    id: 'actor-user-1',
    orgId: ORG,
    kind: 'user',
    refId: 'user-1',
    displayName: 'Viewer',
    handle: 'viewer',
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: now,
    updatedAt: now,
  });
  actors.rows.set(`${ORG}:user:user-2`, {
    id: 'actor-user-2',
    orgId: ORG,
    kind: 'user',
    refId: 'user-2',
    displayName: 'Owner',
    handle: 'owner',
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: now,
    updatedAt: now,
  });
  await members.ensure({
    orgId: ORG,
    threadId: THREAD,
    actorId: 'actor-user-2',
    role: 'owner',
    joinedAt: now,
  });
  const access = new ThreadAccessService(actors, members);
  return { threads, members, actors, access };
}

const VIEWER: Principal = {
  kind: 'user',
  userId: 'user-1',
  orgId: ORG,
  capabilities: ['desk.read'],
  isHostAdmin: false,
};

describe('ThreadAccessService write 403', () => {
  test('a viewer cannot create, write or manage a thread', async () => {
    const { threads, members, access } = await harness();
    const thread = await threads.findById(ORG, THREAD);
    if (thread === undefined) {
      throw new Error('missing thread');
    }
    await expect(access.assertCreate(ORG, VIEWER)).rejects.toBeInstanceOf(ForbiddenException);
    await members.ensure({
      orgId: ORG,
      threadId: THREAD,
      actorId: 'actor-user-1',
      role: 'member',
      joinedAt: '2026-01-01T00:00:00.000Z',
    });
    await expect(access.assertWrite(ORG, thread, VIEWER)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(access.assertManage(ORG, thread, VIEWER)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});

describe('ThreadAccessService subagent child threads', () => {
  test('child thread read/write follows its parent thread access', async () => {
    const threads = new MemoryThreads();
    threads.seed(
      memoryThread({
        id: THREAD,
        orgId: ORG,
        kind: 'chat',
        visibility: 'org',
      }),
    );
    const child = memoryThread({
      id: 'child-1',
      orgId: ORG,
      kind: 'subagent',
      visibility: 'members',
      parentThreadId: THREAD,
    });
    threads.seed(child);
    const members = new MemoryThreadMembers();
    const actors = new MemoryActorStore();
    const now = '2026-01-01T00:00:00.000Z';
    for (const refId of ['user-1', 'user-2']) {
      actors.rows.set(`${ORG}:user:${refId}`, {
        id: `actor-${refId}`,
        orgId: ORG,
        kind: 'user',
        refId,
        displayName: refId,
        handle: refId,
        avatar: null,
        color: null,
        status: 'active',
        listed: true,
        createdAt: now,
        updatedAt: now,
      });
    }
    const access = new ThreadAccessService(actors, members, threads);
    const user: Principal = {
      kind: 'user',
      userId: 'user-1',
      orgId: ORG,
      capabilities: ['desk.read', 'desk.write'],
      isHostAdmin: false,
    };
    await expect(access.assertRead(ORG, child, user)).resolves.toBeDefined();
    await expect(access.assertWrite(ORG, child, user)).resolves.toBeDefined();
    const viewer: Principal = {
      kind: 'user',
      userId: 'user-2',
      orgId: ORG,
      capabilities: ['desk.read'],
      isHostAdmin: false,
    };
    await expect(access.assertRead(ORG, child, viewer)).resolves.toBeDefined();
    await expect(access.assertWrite(ORG, child, viewer)).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('ThreadAccessService private thread 403', () => {
  test('a non-member cannot read a members thread', async () => {
    const { threads, access } = await harness();
    const thread = await threads.findById(ORG, THREAD);
    if (thread === undefined) {
      throw new Error('missing thread');
    }
    await expect(access.assertRead(ORG, thread, PRINCIPAL)).rejects.toBeInstanceOf(ThreadForbidden);
  });

  test('a viewer member cannot update the thread binding', async () => {
    const { threads, members, access } = await harness();
    await members.ensure({
      orgId: ORG,
      threadId: THREAD,
      actorId: 'actor-user-1',
      role: 'member',
      joinedAt: '2026-01-01T00:00:00.000Z',
    });
    const binding = new UpdateThreadBindingUseCase(
      threads,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      access,
      {} as never,
      {} as never,
    );
    await expect(
      binding.execute({
        orgId: ORG,
        threadId: THREAD,
        principal: VIEWER,
        body: { runProfileId: null },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  test('peripheral thread use cases reject before reading their payload', async () => {
    const { threads, access } = await harness();
    const history = Object.create(ThreadHistoryPagePort.prototype) as ThreadHistoryPagePort;
    history.syncSlice = async () => {
      throw new Error('history must not be read for a non-member');
    };
    const attachments = Object.create(
      AttachmentRepositoryPort.prototype,
    ) as AttachmentRepositoryPort;
    attachments.listByThread = async () => {
      throw new Error('attachments must not be read for a non-member');
    };
    const event = new GetThreadEventUseCase(threads, history, access);
    const listAttachments = new ListThreadAttachmentsUseCase(threads, attachments, access);

    await expect(
      event.execute({ orgId: ORG, threadId: THREAD, threadSeq: 1, principal: PRINCIPAL }),
    ).rejects.toBeInstanceOf(ThreadForbidden);
    await expect(listAttachments.execute(ORG, THREAD, PRINCIPAL)).rejects.toBeInstanceOf(
      ThreadForbidden,
    );
  });
});

describe('ThreadAccessService workflow threads', () => {
  test('desk.read users can read workflow threads but cannot write, manage or delete them', async () => {
    const { threads, access } = await harness();
    const workflow = threads.seed(
      memoryThread({ id: 'workflow-1', orgId: ORG, kind: 'workflow', visibility: 'org' }),
    );
    await expect(access.assertRead(ORG, workflow, VIEWER)).resolves.toMatchObject({
      facts: { kind: 'workflow' },
    });
    const noRead: Principal = { ...VIEWER, capabilities: [] };
    await expect(access.assertRead(ORG, workflow, noRead)).rejects.toBeInstanceOf(ThreadForbidden);
    await expect(access.assertWrite(ORG, workflow, PRINCIPAL)).rejects.toThrow(
      'Workflow threads are read-only',
    );
    await expect(access.assertArchive(ORG, workflow, PRINCIPAL)).resolves.toBeDefined();
    await expect(access.assertArchive(ORG, workflow, VIEWER)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(access.assertManage(ORG, workflow, PRINCIPAL)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    const deleteThread = new DeleteThreadUseCase(
      threads,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      access,
      {} as never,
      {} as never,
    );
    await expect(
      deleteThread.execute({ orgId: ORG, threadId: workflow.id, principal: PRINCIPAL }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  test('workflow thread self-leave membership changes are forbidden', async () => {
    const { threads, members, access } = await harness();
    const workflow = threads.seed(
      memoryThread({ id: 'workflow-2', orgId: ORG, kind: 'workflow', visibility: 'org' }),
    );
    await members.ensure({
      orgId: ORG,
      threadId: workflow.id,
      actorId: 'actor-user-1',
      role: 'owner',
      joinedAt: '2026-01-01T00:00:00.000Z',
    });
    const removeMember = new RemoveThreadMemberUseCase(
      threads,
      members,
      {} as never,
      access,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(
      removeMember.execute({
        orgId: ORG,
        threadId: workflow.id,
        actorId: 'actor-user-1',
        principal: VIEWER,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(await members.listByThread(ORG, workflow.id)).toHaveLength(1);
  });
});
