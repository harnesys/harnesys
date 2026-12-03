import { Controller, Get, Param, Query } from '@harnesys/brix';
import type { ListEscalationEventsQuery, ListEscalationEventsResponse } from '@harnesys/contracts';
import { ListEscalationEventsQuerySchema } from '@harnesys/contracts';
import { ListEscalationEventsUseCase } from '../../application/escalation/list-escalation-events.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@Controller('orgs/:orgId/escalation-events')
export class EscalationEventsController {
  constructor(private readonly listEvents: ListEscalationEventsUseCase) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Query(ListEscalationEventsQuerySchema) query: ListEscalationEventsQuery,
  ): Promise<ListEscalationEventsResponse> {
    return this.listEvents.execute({ principal, orgId, query });
  }
}
