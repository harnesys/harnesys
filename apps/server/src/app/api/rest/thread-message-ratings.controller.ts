import { Body, Controller, Delete, Get, HttpCode, Param, Put, UseGuards } from '@harnesys/brix';
import type {
  ListThreadMessageRatingsResponse,
  SetThreadMessageRatingBody,
  ThreadMessageRating,
} from '@harnesys/contracts';
import { SetThreadMessageRatingBodySchema } from '@harnesys/contracts';
import { DeleteThreadMessageRatingUseCase } from '../../application/threads/delete-thread-message-rating.use-case.ts';
import { ListThreadMessageRatingsUseCase } from '../../application/threads/list-thread-message-ratings.use-case.ts';
import { SetThreadMessageRatingUseCase } from '../../application/threads/set-thread-message-rating.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/threads')
export class ThreadMessageRatingsController {
  constructor(
    private readonly listRatings: ListThreadMessageRatingsUseCase,
    private readonly setRating: SetThreadMessageRatingUseCase,
    private readonly deleteRating: DeleteThreadMessageRatingUseCase,
  ) {}

  @Get(':threadId/message-ratings')
  list(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ListThreadMessageRatingsResponse> {
    return this.listRatings.execute({ orgId, threadId, principal });
  }

  @Put(':threadId/messages/:threadSeq/rating')
  set(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('threadSeq') threadSeq: string,
    @Body(SetThreadMessageRatingBodySchema) body: SetThreadMessageRatingBody,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadMessageRating> {
    return this.setRating.execute({
      orgId,
      threadId,
      threadSeq: Number(threadSeq),
      value: body.value,
      principal,
    });
  }

  @Delete(':threadId/messages/:threadSeq/rating')
  @HttpCode(204)
  async remove(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('threadSeq') threadSeq: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<void> {
    await this.deleteRating.execute({
      orgId,
      threadId,
      threadSeq: Number(threadSeq),
      principal,
    });
  }
}
