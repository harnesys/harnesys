import { Injectable } from '@harnesys/brix';
import type { ThreadSummary } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface RemoveThreadParticipantRequest {
  orgId: string;
  threadId: string;
  participantId: string;
  principal?: Principal;
}

@Injectable()
export class RemoveThreadParticipantUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly participants: ThreadParticipantRepositoryPort,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly access: ThreadAccessService,
    private readonly audience: ThreadAudienceResolver,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {}

  async execute(request: RemoveThreadParticipantRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertManage(request.orgId, thread, request.principal);
    }
    await this.participants.remove(request.orgId, thread.id, request.participantId);
    this.audience.invalidate(request.orgId, thread.id);
    const summary = await this.assembler.execute({ orgId: request.orgId, thread });
    await this.notifier.publishSummary(request.orgId, summary);
    return summary;
  }
}
