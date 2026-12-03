import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { InboxListQuery, InboxListResponse } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { decodeCreatedAtCursor } from '../cursor.ts';
import { InboxService } from './inbox.service.ts';

export interface ListInboxInput {
  principal: Principal;
  orgId: string;
  query: InboxListQuery;
}

@Injectable()
export class ListInboxUseCase {
  constructor(private readonly inbox: InboxService) {}

  async execute(input: ListInboxInput): Promise<InboxListResponse> {
    if (!authorize(input.principal, 'desk.read', { orgId: input.orgId })) {
      throw new ForbiddenException('desk.read capability is required');
    }
    return await this.inbox.list({
      principal: input.principal,
      orgId: input.orgId,
      query: input.query,
      ...(input.query.cursor === undefined
        ? {}
        : { cursor: decodeCreatedAtCursor(input.query.cursor, 'inbox') }),
    });
  }
}
