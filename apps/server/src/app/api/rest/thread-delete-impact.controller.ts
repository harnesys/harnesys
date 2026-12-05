import { Controller, Get, Param, UseGuards } from '@harnesys/brix';
import type { ThreadDeleteImpact } from '@harnesys/contracts';
import { ThreadDeleteImpactUseCase } from '../../application/threads/thread-delete-impact.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/threads')
export class ThreadDeleteImpactController {
  constructor(private readonly impact: ThreadDeleteImpactUseCase) {}

  @Get(':threadId/delete-impact')
  deleteImpact(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadDeleteImpact> {
    return this.impact.execute({ orgId, threadId, principal });
  }
}
