import {
  type BrixContext,
  Controller,
  Ctx,
  ForbiddenException,
  Param,
  Post,
  UseGuards,
} from '@harnesys/brix';
import {
  NodeTicketAccess,
  ticketCredentialOf,
} from '../../application/identity/node-ticket-access.ts';
import { EnsureWorkspaceUseCase } from '../../application/source/ensure-workspace.use-case.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import { OrgAccessOrTicketGuard } from '../guards/org-access-or-ticket.guard.ts';
import { sessionPrincipalOf } from '../guards/session.guard.ts';

export interface EnsureWorkspaceResponse {
  ensured: boolean;
}

@UseGuards(OrgAccessOrTicketGuard)
@Controller('orgs/:orgId/workspace')
export class WorkspaceController {
  constructor(
    private readonly ensureWorkspace: EnsureWorkspaceUseCase,
    private readonly tickets: NodeTicketAccess,
  ) {}

  @Post('ensure')
  async ensure(
    @Param('orgId') orgId: string,
    @Ctx() ctx: BrixContext,
  ): Promise<EnsureWorkspaceResponse> {
    const ticket = ticketCredentialOf(ctx.req.raw);
    if (ticket) {
      const verified = await this.tickets.verify({
        ticket,
        orgId,
        requiredActions: ['source.write'],
      });
      this.tickets.consume(verified);
    } else {
      const principal = sessionPrincipalOf(ctx);
      if (!principal || !authorize(principal, 'source.write', { orgId })) {
        throw new ForbiddenException('source.write capability is required');
      }
    }
    return { ensured: await this.ensureWorkspace.execute(orgId) };
  }
}
