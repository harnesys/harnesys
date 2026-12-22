import { ForbiddenException, Injectable } from '@harnesys/brix';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { SetApprovalArchiveUseCase } from '../approvals/set-approval-archive.use-case.ts';
import { userActingActor } from '../identity/acting-actor.ts';

export interface SetInboxApprovalArchiveInput {
  principal: Principal;
  orgId: string;
  approvalId: string;
  archived: boolean;
}

@Injectable()
export class SetInboxApprovalArchiveUseCase {
  constructor(private readonly approvals: SetApprovalArchiveUseCase) {}

  async execute(input: SetInboxApprovalArchiveInput): Promise<void> {
    if (!authorize(input.principal, 'desk.read', { orgId: input.orgId })) {
      throw new ForbiddenException('desk.read capability is required');
    }
    await this.approvals.execute({
      orgId: input.orgId,
      approvalId: input.approvalId,
      archived: input.archived,
      acting: userActingActor(input.principal),
    });
  }
}
