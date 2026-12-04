import type {
  EscalateIssueBody,
  EscalationEventKind,
  EscalationIssuePreview,
} from '@harnesys/contracts';
import { EscalationNoPendingStep } from '../../domain/escalation/escalation.error.ts';
import type { EscalationPolicyRecord } from '../../domain/escalation/escalation.ts';
import type { IssueEventContext } from './escalation-issue-context.service.ts';
import { emptyEscalationIssuePreview as emptyPreview } from './escalation-mappers.ts';

export type EscalationPrecheckResult =
  | { context: IssueEventContext; policy: EscalationPolicyRecord }
  | { preview: EscalationIssuePreview };

export function precheckEscalationRequest(input: {
  body: EscalateIssueBody;
  issueId: string;
  context: IssueEventContext | null;
}): EscalationPrecheckResult {
  const { context } = input;
  if (context !== null && context.policy !== null) {
    return { context, policy: context.policy };
  }
  const reason =
    context === null
      ? noContextReason(input.body.event)
      : (context.reason ?? 'No escalation policy covers this issue');
  const preview = emptyPreview({
    issueId: input.issueId,
    event: context === null ? null : context.event,
    reason,
  });
  if (input.body.confirm) {
    throw new EscalationNoPendingStep('No escalation step is pending for this issue', {
      ...(context === null ? {} : { event: context.event }),
      reason,
      preview,
    });
  }
  return { preview };
}

function noContextReason(event: EscalationEventKind | undefined): string {
  return event === undefined
    ? 'The issue is not unassigned, stalled or overdue in a started column'
    : `The requested ${event} event does not apply to this issue`;
}
