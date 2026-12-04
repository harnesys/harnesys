import type {
  EscalateIssueResponse,
  EscalationEventKind,
  EscalationIssuePreview,
} from '@harnesys/contracts';
import { EscalationStepInFlight } from '../../domain/escalation/escalation.error.ts';

export function escalationStepInFlightResponse(input: {
  confirm: boolean;
  issueId: string;
  policyId: string;
  event: EscalationEventKind;
  stepId: string;
  reason: string;
  preview: EscalationIssuePreview;
}): EscalateIssueResponse {
  const options = ['retry', 'reassign'];
  input.preview.reason = input.reason;
  input.preview.options = options;
  if (!input.confirm) {
    return { preview: input.preview, event: null, skipped: [] };
  }
  throw new EscalationStepInFlight(input.reason, {
    issueId: input.issueId,
    policyId: input.policyId,
    stepId: input.stepId,
    event: input.event,
    options,
    preview: input.preview,
  });
}
