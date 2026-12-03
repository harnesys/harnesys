import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { InboxReadAllResponse } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { InboxService } from './inbox.service.ts';

export interface MarkAllInboxReadInput {
  principal: Principal;
  orgId: string;
}

@Injectable()
export class MarkAllInboxReadUseCase {
  constructor(private readonly inbox: InboxService) {}

  async execute(input: MarkAllInboxReadInput): Promise<InboxReadAllResponse> {
    if (!authorize(input.principal, 'desk.read', { orgId: input.orgId })) {
      throw new ForbiddenException('desk.read capability is required');
    }
    return { updated: await this.inbox.markAllRead(input.principal, input.orgId) };
  }
}
