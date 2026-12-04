import { Controller, Param, Post, Req, UseGuards } from '@harnesys/brix';
import type { UndoCompactResponse } from '@harnesys/contracts';
import { CompactThreadUseCase } from '../../application/threads/compact-thread.use-case.ts';
import { UndoThreadCompactUseCase } from '../../application/threads/undo-thread-compact.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { OrgIdHeader } from '../org-id.ts';
import { streamCompactSse } from './thread-compact-sse.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('threads')
export class ThreadCompactController {
  constructor(
    private readonly compactThread: CompactThreadUseCase,
    private readonly undoThreadCompact: UndoThreadCompactUseCase,
  ) {}

  @Post(':threadId/compact')
  compact(
    @OrgIdHeader() orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
    @Req() request: CompatRequest,
  ): Response {
    return streamCompactSse((emit) =>
      this.compactThread.execute({
        orgId,
        threadId,
        principal,
        signal: request.req.raw.signal,
        onRun: (runId) => emit('compact.accepted', JSON.stringify({ runId })),
      }),
    );
  }

  @Post(':threadId/compact/undo')
  undo(
    @OrgIdHeader() orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<UndoCompactResponse> {
    return this.undoThreadCompact.execute({ orgId, threadId, principal });
  }
}

interface CompatRequest {
  req: { raw: Request };
}
