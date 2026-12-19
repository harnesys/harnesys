import { Controller, Param, Patch, UseGuards } from '@harnesys/brix';
import type { ThreadSummary } from '@harnesys/contracts';
import { SetThreadArchiveUseCase } from '../../application/threads/set-thread-archive.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/threads')
export class ThreadArchiveController {
  constructor(private readonly setThreadArchive: SetThreadArchiveUseCase) {}

  @Patch(':threadId/archive')
  archive(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadSummary> {
    return this.setThreadArchive.execute({ orgId, threadId, archived: true, principal });
  }

  @Patch(':threadId/unarchive')
  unarchive(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadSummary> {
    return this.setThreadArchive.execute({ orgId, threadId, archived: false, principal });
  }
}
