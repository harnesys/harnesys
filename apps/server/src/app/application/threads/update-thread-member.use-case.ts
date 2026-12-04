import { Injectable } from '@harnesys/brix';
import type { ThreadSummary, UpdateThreadMemberBody } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadMemberInvalid, ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface UpdateThreadMemberRequest {
  orgId: string;
  threadId: string;
  actorId: string;
  principal: Principal;
  body: UpdateThreadMemberBody;
}

@Injectable()
export class UpdateThreadMemberUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly access: ThreadAccessService,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly audience: ThreadAudienceResolver,
  ) {}

  async execute(request: UpdateThreadMemberRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const context = await this.access.assertManage(request.orgId, thread, request.principal);
    if (thread.kind === 'direct') {
      throw new ThreadMemberInvalid('direct thread membership is immutable');
    }
    if (thread.kind === 'issue' || thread.kind === 'schedule' || thread.kind === 'webhook') {
      throw new ThreadMemberInvalid(`a ${thread.kind} thread has exactly one runtime agent member`);
    }
    const target = context.members.find((row) => row.actorId === request.actorId);
    if (target === undefined) {
      throw new ThreadMemberInvalid(`actor ${request.actorId} is not a member of this thread`);
    }
    if (target.role === 'owner' && request.body.role === 'member') {
      const owners = context.members.filter((row) => row.role === 'owner');
      if (owners.length <= 1) {
        throw new ThreadMemberInvalid(
          'the last owner cannot be demoted; transfer ownership to another member first',
        );
      }
    }
    await this.members.setRole(request.orgId, thread.id, request.actorId, request.body.role);
    this.audience.invalidate(request.orgId, thread.id);
    return this.assembler.execute({
      orgId: request.orgId,
      thread,
      ...(context.actor === undefined ? {} : { actorId: context.actor.id }),
    });
  }
}
