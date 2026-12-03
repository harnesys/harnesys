import { ForbiddenException, Injectable } from '@harnesys/brix';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { InboxService } from './inbox.service.ts';

export interface MarkInboxReadInput {
  principal: Principal;
  orgId: string;
  id: string;
}

@Injectable()
export class MarkInboxReadUseCase {
  constructor(private readonly inbox: InboxService) {}

  async execute(input: MarkInboxReadInput): Promise<void> {
    if (!authorize(input.principal, 'desk.read', { orgId: input.orgId })) {
      throw new ForbiddenException('desk.read capability is required');
    }
    await this.inbox.markRead(input.principal, input.orgId, input.id);
  }
}
