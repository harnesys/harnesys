import type { ApprovalKind } from '@harnesys/contracts';
import type { ApprovalRecord } from './approval.ts';

export abstract class ApprovalApplyPort {
  abstract readonly kind: ApprovalKind;
  abstract assertDecidable?(orgId: string, approval: ApprovalRecord): Promise<void>;
  abstract applyApproved(orgId: string, approval: ApprovalRecord): Promise<void>;
  abstract applyDenied(orgId: string, approval: ApprovalRecord): Promise<void>;
}
