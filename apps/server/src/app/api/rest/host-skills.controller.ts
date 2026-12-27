import {
  type BrixContext,
  Controller,
  Ctx,
  ForbiddenException,
  HttpCode,
  Param,
  Post,
} from '@harnesys/brix';
import {
  NodeTicketAccess,
  ticketCredentialOf,
} from '../../application/identity/node-ticket-access.ts';
import type { RestoreSystemSkillResponse } from '../../application/skills/restore-system-skill.use-case.ts';
import { RestoreSystemSkillUseCase } from '../../application/skills/restore-system-skill.use-case.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import { sessionPrincipalOf } from '../guards/session.guard.ts';

@Controller('host/system-skills')
export class HostSkillsController {
  constructor(
    private readonly restoreSkill: RestoreSystemSkillUseCase,
    private readonly tickets: NodeTicketAccess,
  ) {}

  @Post(':name/restore')
  @HttpCode(200)
  async restore(
    @Param('name') name: string,
    @Ctx() ctx: BrixContext,
  ): Promise<RestoreSystemSkillResponse> {
    const ticket = ticketCredentialOf(ctx.req.raw);
    if (ticket) {
      const verified = await this.tickets.verify({
        ticket,
        orgId: null,
        requiredActions: ['source.write'],
      });
      this.tickets.consume(verified);
    } else {
      const principal = sessionPrincipalOf(ctx);
      if (
        principal?.kind !== 'user' ||
        !authorize(principal, 'source.write', { orgId: principal.orgId })
      ) {
        throw new ForbiddenException('source.write capability is required');
      }
    }
    return this.restoreSkill.execute({ name });
  }
}
