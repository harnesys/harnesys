import { Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@harnesys/brix';
import type { InboxListQuery, InboxListResponse, InboxReadAllResponse } from '@harnesys/contracts';
import { InboxListQuerySchema } from '@harnesys/contracts';
import { ListInboxUseCase } from '../../application/notifications/list-inbox.use-case.ts';
import { MarkAllInboxReadUseCase } from '../../application/notifications/mark-all-inbox-read.use-case.ts';
import { MarkInboxReadUseCase } from '../../application/notifications/mark-inbox-read.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/inbox')
export class InboxController {
  constructor(
    private readonly listInbox: ListInboxUseCase,
    private readonly markRead: MarkInboxReadUseCase,
    private readonly markAllRead: MarkAllInboxReadUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Query(InboxListQuerySchema) query: InboxListQuery,
  ): Promise<InboxListResponse> {
    return this.listInbox.execute({ principal, orgId, query });
  }

  @Post('notifications/:id/read')
  @HttpCode(204)
  async markNotificationRead(
    @Param('orgId') orgId: string,
    @Param('id') id: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<void> {
    await this.markRead.execute({ principal, orgId, id });
  }

  @Post('read-all')
  markAll(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<InboxReadAllResponse> {
    return this.markAllRead.execute({ principal, orgId });
  }
}
