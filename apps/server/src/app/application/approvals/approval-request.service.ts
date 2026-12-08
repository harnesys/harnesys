import { Injectable } from '@harnesys/brix';
import { ApprovalNotFoundException } from '../../domain/approval/approval.error.ts';
import type { ApprovalRecord, ApprovalRequestDraft } from '../../domain/approval/approval.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { ApprovalTargetResolver } from './approval-target.resolver.ts';

export interface ApprovalRequester {
  request(orgId: string, draft: ApprovalRequestDraft): Promise<ApprovalRequestOutcome>;
}

export interface ApprovalRequestOutcome {
  approval: ApprovalRecord;
  created: boolean;
}

@Injectable()
export class ApprovalRequestService implements ApprovalRequester {
  constructor(
    private readonly store: ApprovalStorePort,
    private readonly events: ApprovalEventsPort,
    private readonly targets: ApprovalTargetResolver,
  ) {}

  async request(orgId: string, draft: ApprovalRequestDraft): Promise<ApprovalRequestOutcome> {
    const { targetActorId: override, ...rest } = draft;
    const targetActorId =
      override !== undefined
        ? override
        : await this.targets.resolve(orgId, {
            runId: draft.runId,
            agentId: draft.agentId,
          });
    const result = await this.store.request(orgId, { ...rest, targetActorId });
    const approval = await this.store.get(orgId, result.id);
    if (approval === null) {
      throw new ApprovalNotFoundException(result.id);
    }
    if (result.created) {
      this.events.emit(orgId, { type: 'requested', approval });
    }
    return { approval, created: result.created };
  }
}
