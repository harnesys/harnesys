import { Injectable } from '@harnesys/brix';
import type { ThreadSummary } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface SetThreadArchiveRequest {
  orgId: string;
  threadId: string;
  archived: boolean;
  principal: Principal;
}

@Injectable()
export class SetThreadArchiveUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly access: ThreadAccessService,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {}

  async execute(request: SetThreadArchiveRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    await this.access.assertArchive(request.orgId, thread, request.principal);
    const currentArchivedAt = thread.archivedAt ?? null;
    const nextArchivedAt = request.archived
      ? (currentArchivedAt ?? new Date().toISOString())
      : null;
    if (currentArchivedAt !== nextArchivedAt) {
      await this.threads.patch(request.orgId, thread.id, { archivedAt: nextArchivedAt });
    }
    const summary = await this.assembler.execute({
      orgId: request.orgId,
      thread: (await this.threads.findById(request.orgId, thread.id)) ?? thread,
    });
    await this.notifier.publishSummary(request.orgId, summary);
    return summary;
  }
}
