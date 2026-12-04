import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ListEscalationEventsQuery, ListEscalationEventsResponse } from '@harnesys/contracts';
import { EscalationEventRepositoryPort } from '../../domain/escalation/escalation.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { toEscalationEventPublic } from './escalation-mappers.ts';

export interface ListEscalationEventsRequest {
  principal?: Principal;
  orgId: string;
  query: ListEscalationEventsQuery;
}

@Injectable()
export class ListEscalationEventsUseCase {
  constructor(private readonly events: EscalationEventRepositoryPort) {}

  async execute(request: ListEscalationEventsRequest): Promise<ListEscalationEventsResponse> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.read', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.read capability is required');
    }
    const items = await this.events.listBySubject(
      request.orgId,
      request.query.subjectKind,
      request.query.subjectId,
      request.query.limit,
    );
    return { items: items.map(toEscalationEventPublic) };
  }
}
