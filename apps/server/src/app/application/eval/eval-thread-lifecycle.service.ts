import { Injectable } from '@harnesys/brix';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { DeleteThreadUseCase } from '../threads/delete-thread.use-case.ts';
import { ThreadBroadcastNotifier } from '../threads/thread-broadcast.notifier.ts';
import { evalBenchIdOf } from '../threads/thread-origin.ts';
import { ThreadSummaryAssembler } from '../threads/thread-summary.assembler.ts';

/**
 * Keeps the user-visible thread list in sync with Eval lifecycle actions.
 *
 * Eval trials run in ordinary chat threads. Some participants (variant columns)
 * use ephemeral agents that are deleted after the run. Those threads stay useful
 * as trial transcripts for archived/restored evals, but must not linger as active
 * threads after their eval or ephemeral agent is gone.
 */
@Injectable()
export class EvalThreadLifecycleService {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly notifier: ThreadBroadcastNotifier,
    private readonly deleteThread: DeleteThreadUseCase,
  ) {}

  async archiveBenchThreads(
    orgId: string,
    benchId: string,
    archived: boolean,
    extraThreadIds: readonly string[] = [],
  ): Promise<void> {
    const ids = await this.collectBenchThreadIds(orgId, benchId, extraThreadIds);
    const now = new Date().toISOString();
    for (const threadId of ids) {
      const thread = await this.threads.findById(orgId, threadId);
      if (thread === undefined) {
        continue;
      }
      const current = thread.archivedAt ?? null;
      const next = archived ? (current ?? now) : null;
      if (current === next) {
        continue;
      }
      await this.patchAndPublish(orgId, threadId, next);
    }
  }

  async deleteBenchThreads(
    orgId: string,
    benchId: string,
    extraThreadIds: readonly string[] = [],
  ): Promise<void> {
    const ids = await this.collectBenchThreadIds(orgId, benchId, extraThreadIds);
    for (const threadId of ids) {
      try {
        await this.deleteThread.execute({ orgId, threadId });
      } catch (error) {
        if (!(error instanceof ThreadNotFoundException)) {
          throw error;
        }
      }
    }
  }

  async archiveActorThreads(orgId: string, actorId: string): Promise<void> {
    const ids = await this.members.listThreadIdsByActor(orgId, actorId);
    const now = new Date().toISOString();
    for (const threadId of ids) {
      const thread = await this.threads.findById(orgId, threadId);
      if (thread === undefined || thread.kind === 'group' || (thread.archivedAt ?? null) !== null) {
        continue;
      }
      await this.patchAndPublish(orgId, threadId, now);
    }
  }

  private async collectBenchThreadIds(
    orgId: string,
    benchId: string,
    extraThreadIds: readonly string[],
  ): Promise<string[]> {
    const ids = new Set(extraThreadIds);
    for (const thread of await this.threads.listByOrg(orgId)) {
      if (evalBenchIdOf(thread) === benchId) {
        ids.add(thread.id);
      }
    }
    return [...ids];
  }

  private async patchAndPublish(
    orgId: string,
    threadId: string,
    archivedAt: string | null,
  ): Promise<void> {
    const updated = await this.threads.patch(orgId, threadId, { archivedAt });
    const summary = await this.assembler.execute({ orgId, thread: updated });
    await this.notifier.publishSummary(orgId, summary);
  }
}
