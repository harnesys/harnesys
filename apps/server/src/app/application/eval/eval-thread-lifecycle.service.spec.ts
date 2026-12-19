import { describe, expect, test } from 'bun:test';
import type { ThreadSummary } from '@harnesys/contracts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { DeleteThreadUseCase } from '../threads/delete-thread.use-case.ts';
import { MemoryThreadMembers, MemoryThreads, memoryThread } from '../threads/thread.fakes.ts';
import { ThreadBroadcastNotifier } from '../threads/thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from '../threads/thread-summary.assembler.ts';
import { EvalThreadLifecycleService } from './eval-thread-lifecycle.service.ts';

const ORG = 'org-1';

function setup(threads: ThreadRecord[]) {
  const repo = new MemoryThreads();
  for (const thread of threads) {
    repo.seed(thread);
  }
  const members = new MemoryThreadMembers();
  const published: string[] = [];
  const deleted: string[] = [];
  const assembler: ThreadSummaryAssembler = Object.assign(
    Object.create(ThreadSummaryAssembler.prototype),
    {
      execute: async ({ thread }: { thread: ThreadRecord }) =>
        ({ id: thread.id, archivedAt: thread.archivedAt }) as ThreadSummary,
    },
  );
  const notifier: ThreadBroadcastNotifier = Object.assign(
    Object.create(ThreadBroadcastNotifier.prototype),
    {
      publishSummary: async (_orgId: string, summary: ThreadSummary) => {
        published.push(summary.id);
      },
    },
  );
  const deleter: DeleteThreadUseCase = Object.assign(Object.create(DeleteThreadUseCase.prototype), {
    execute: async ({ threadId }: { orgId: string; threadId: string }) => {
      deleted.push(threadId);
      await repo.delete(ORG, threadId);
    },
  });
  const service = new EvalThreadLifecycleService(repo, members, assembler, notifier, deleter);
  return { service, repo, members, published, deleted };
}

function evalThread(id: string, benchId: string, extra: Partial<ThreadRecord> = {}): ThreadRecord {
  return memoryThread({
    id,
    title: `Eval: ${id}`,
    metadata: { origin: 'eval', evalBenchId: benchId },
    ...extra,
  });
}

describe('EvalThreadLifecycleService', () => {
  test('archives and restores every thread attached to an eval bench', async () => {
    const { service, repo, published, members } = setup([
      evalThread('bench-thread', 'bench-1'),
      evalThread('linked-thread', 'bench-1'),
      evalThread('other-bench', 'bench-2'),
      memoryThread({ id: 'manual-thread' }),
    ]);

    await service.archiveBenchThreads(ORG, 'bench-1', true, ['linked-thread']);
    expect(repo.rows.get('bench-thread')?.archivedAt).not.toBeNull();
    expect(repo.rows.get('linked-thread')?.archivedAt).not.toBeNull();
    expect(repo.rows.get('other-bench')?.archivedAt).toBeNull();
    expect(repo.rows.get('manual-thread')?.archivedAt).toBeNull();
    expect(published.sort()).toEqual(['bench-thread', 'linked-thread']);

    await service.archiveBenchThreads(ORG, 'bench-1', false);
    expect(repo.rows.get('bench-thread')?.archivedAt).toBeNull();
    expect(repo.rows.get('linked-thread')?.archivedAt).toBeNull();
    expect(members).toBeDefined();
  });

  test('deletes the eval bench threads and ignores already-missing ids', async () => {
    const { service, repo, deleted } = setup([
      evalThread('bench-thread', 'bench-1'),
      evalThread('other-bench', 'bench-2'),
    ]);

    await service.deleteBenchThreads(ORG, 'bench-1', ['bench-thread', 'already-gone']);
    expect(deleted.sort()).toEqual(['already-gone', 'bench-thread']);
    expect(repo.rows.has('bench-thread')).toBe(false);
    expect(repo.rows.has('other-bench')).toBe(true);
  });

  test('archives non-group threads owned by an ephemeral agent actor', async () => {
    const { service, repo, members, published } = setup([
      memoryThread({ id: 'agent-chat' }),
      memoryThread({ id: 'agent-group', kind: 'group' }),
      memoryThread({ id: 'other-chat' }),
    ]);
    await members.ensure({
      orgId: ORG,
      threadId: 'agent-chat',
      actorId: 'actor-ephemeral',
      role: 'member',
      joinedAt: '2026-01-01T00:00:00.000Z',
    });
    await members.ensure({
      orgId: ORG,
      threadId: 'agent-group',
      actorId: 'actor-ephemeral',
      role: 'member',
      joinedAt: '2026-01-01T00:00:00.000Z',
    });

    await service.archiveActorThreads(ORG, 'actor-ephemeral');

    expect(repo.rows.get('agent-chat')?.archivedAt).not.toBeNull();
    expect(repo.rows.get('agent-group')?.archivedAt).toBeNull();
    expect(repo.rows.get('other-chat')?.archivedAt).toBeNull();
    expect(published).toEqual(['agent-chat']);
  });
});
