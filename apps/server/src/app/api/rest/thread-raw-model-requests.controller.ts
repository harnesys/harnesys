import { Controller, Get, Param, UseGuards } from '@harnesys/brix';
import { GetThreadRawModelRequestUseCase } from '../../application/threads/get-thread-raw-model-request.use-case.ts';
import { ListThreadRawModelRequestsUseCase } from '../../application/threads/list-thread-raw-model-requests.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { OrgIdHeader } from '../org-id.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('threads')
export class ThreadRawModelRequestsController {
  constructor(
    private readonly list: ListThreadRawModelRequestsUseCase,
    private readonly get: GetThreadRawModelRequestUseCase,
  ) {}

  @Get(':threadId/raw-model-requests')
  async listRequests(
    @OrgIdHeader() orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ) {
    return { items: await this.list.execute(orgId, threadId, principal) };
  }

  @Get(':threadId/raw-model-requests/:name')
  async getRequest(
    @OrgIdHeader() orgId: string,
    @Param('threadId') threadId: string,
    @Param('name') name: string,
    @SessionPrincipal() principal: Principal,
  ) {
    return this.get.execute(orgId, threadId, name, principal);
  }
}
