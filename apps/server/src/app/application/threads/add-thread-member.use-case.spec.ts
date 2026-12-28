import { describe, expect, test } from 'bun:test';
import type { ActorKind } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadMemberInvalid } from '../../domain/thread/thread.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import { AddThreadMemberUseCase } from './add-thread-member.use-case.ts';
import { MemoryThreadMembers, MemoryThreads, memoryThread } from './thread.fakes.ts';
import { toThreadSummary } from './thread.helpers.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

const ORG = 'org-1';
const PRINCIPAL: Principal = {
  kind: 'user',
  userId: 'owner',
  orgId: ORG,
  capabilities: ['desk.read', 'desk.write', 'member.manage'],
  isHostAdmin: false,
};

function actor(id: string, kind: ActorKind): ActorRecord {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id,
    orgId: ORG,
    kind,
    refId: kind === 'agent' ? `agent-${id}` : id,
    displayName: id,
    handle: id,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: now,
    updatedAt: now,
  };
}

function build(thread: ThreadRecord) {
  const threads = new MemoryThreads();
  threads.seed(thread);
  const members = new MemoryThreadMembers();
  const actors = new MemoryActorStore();
  for (const record of [
    actor('owner', 'user'),
    actor('second-user', 'user'),
    actor('agent-1', 'agent'),
    actor('agent-2', 'agent'),
  ]) {
    actors.rows.set(`${ORG}:${record.kind}:${record.refId}`, record);
  }
  const access = Object.create(ThreadAccessService.prototype) as ThreadAccessService;
  access.assertManage = async (_orgId, _thread, _principal) => ({
    actor: (await actors.findById(ORG, 'owner')) ?? undefined,
    members: await members.listByThread(ORG, thread.id),
    facts: {
      kind: thread.kind,
      visibility: thread.visibility,
      actorId: 'owner',
      capabilities: ['desk.read', 'desk.write', 'member.manage'],
      memberRoles: new Map(),
      memberActorIds: new Set(),
      hasActiveOwner: true,
      linkedExternalRead: false,
    },
  });
  const assembler = Object.create(ThreadSummaryAssembler.prototype) as ThreadSummaryAssembler;
  assembler.execute = async ({ thread: current }) =>
    toThreadSummary({
      thread: current,
      members: [],
      participants: [],
      active: null,
      unread: false,
    });
  const audience = Object.create(ThreadAudienceResolver.prototype) as ThreadAudienceResolver;
  audience.invalidate = () => {};
  const notifier = Object.create(ThreadBroadcastNotifier.prototype) as ThreadBroadcastNotifier;
  notifier.publishSummary = async () => {};
  const useCase = new AddThreadMemberUseCase(
    threads,
    members,
    actors,
    access,
    assembler,
    audience,
    notifier,
  );
  return { useCase, members };
}

describe('AddThreadMemberUseCase chat membership rules', () => {
  test('rejects a second agent in a chat thread', async () => {
    const thread = memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' });
    const { useCase, members } = build(thread);
    await members.ensure({
      orgId: ORG,
      threadId: thread.id,
      actorId: 'owner',
      role: 'owner',
      joinedAt: '2026-01-01T00:00:00.000Z',
    });
    await members.ensure({
      orgId: ORG,
      threadId: thread.id,
      actorId: 'agent-1',
      role: 'member',
      joinedAt: '2026-01-01T00:00:00.000Z',
    });

    await expect(
      useCase.execute({
        orgId: ORG,
        threadId: thread.id,
        principal: PRINCIPAL,
        body: { actorId: 'agent-2' },
      }),
    ).rejects.toThrow(ThreadMemberInvalid);
    expect((await members.listByThread(ORG, thread.id)).map((row) => row.actorId)).toEqual([
      'owner',
      'agent-1',
    ]);
  });

  test('rejects a second person in a chat thread', async () => {
    const thread = memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' });
    const { useCase, members } = build(thread);
    await members.ensure({
      orgId: ORG,
      threadId: thread.id,
      actorId: 'owner',
      role: 'owner',
      joinedAt: '2026-01-01T00:00:00.000Z',
    });

    await expect(
      useCase.execute({
        orgId: ORG,
        threadId: thread.id,
        principal: PRINCIPAL,
        body: { actorId: 'second-user' },
      }),
    ).rejects.toThrow(ThreadMemberInvalid);
  });

  test('allows filling the missing agent slot of a chat thread', async () => {
    const thread = memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' });
    const { useCase, members } = build(thread);
    await members.ensure({
      orgId: ORG,
      threadId: thread.id,
      actorId: 'owner',
      role: 'owner',
      joinedAt: '2026-01-01T00:00:00.000Z',
    });

    await useCase.execute({
      orgId: ORG,
      threadId: thread.id,
      principal: PRINCIPAL,
      body: { actorId: 'agent-1' },
    });
    expect((await members.listByThread(ORG, thread.id)).map((row) => row.actorId)).toEqual([
      'owner',
      'agent-1',
    ]);
  });
});
