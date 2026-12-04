import type {
  EscalateIssueResponse,
  EscalationEventKind,
  EscalationIssuePreview,
} from '@harnesys/contracts';
import { EscalationNoPendingStep } from '../../domain/escalation/escalation.error.ts';
import type { EscalationPolicyRecord } from '../../domain/escalation/escalation.ts';
import { emptyEscalationIssuePreview as emptyPreview } from './escalation-mappers.ts';

export function escalationNoStepResponse(input: {
  confirm: boolean;
  issueId: string;
  event: EscalationEventKind;
  policy: EscalationPolicyRecord;
  anchorAt: string;
  reason: 'effective-from' | 'no-step';
}): EscalateIssueResponse {
  const message =
    input.reason === 'effective-from'
      ? 'The policy changed after this subject entered the state; it re-arms at the next activity or reassignment'
      : 'Every step for the current anchor has already fired; reassign the card or wait for new activity';
  const preview: EscalationIssuePreview = {
    ...emptyPreview({
      issueId: input.issueId,
      event: input.event,
      reason: message,
      policy: input.policy,
    }),
    anchorAt: input.anchorAt,
  };
  if (input.confirm) {
    throw new EscalationNoPendingStep('No escalation step is pending for this issue', {
      event: input.event,
      policyId: input.policy.id,
      reason: message,
      options: ['reassign', 'edit-policy'],
      preview,
    });
  }
  return { preview, event: null, skipped: [] };
}
