import type {
  ApprovalDecisionScope,
  ApprovalOption,
  DecideApprovalBody,
} from '@harnesys/contracts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';

export type ResumeDecision = 'approve' | 'approve_once' | 'deny' | 'close';

export function resumeDecisionOf(decision: ApprovalOption): ResumeDecision {
  return decision === 'block_path' ? 'deny' : decision;
}

export function resumePayloadOf(
  decision: ApprovalOption,
  extend?: number,
  scope?: ApprovalDecisionScope,
): Record<string, unknown> {
  if (decision === 'close') {
    return { approved: true, close: true };
  }
  return {
    approved: true,
    ...(extend === undefined ? {} : { extend }),
    ...(scope === undefined ? {} : { scope }),
  };
}

export function extensionOf(body: DecideApprovalBody, decided: ApprovalRecord): number | undefined {
  if (body.decision === 'close') {
    return undefined;
  }
  if (body.extend !== undefined) {
    return body.extend;
  }
  return decided.context.budget?.defaultExtend;
}
