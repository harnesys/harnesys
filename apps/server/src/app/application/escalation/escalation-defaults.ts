import type { EscalationEventKind, EscalationStepInput } from '@harnesys/contracts';

export interface DefaultEscalationPolicy {
  name: string;
  event: EscalationEventKind;
  steps: EscalationStepInput[];
}

const NOTIFY = { kind: 'notify' } as const;

export const DEFAULT_ESCALATION_POLICIES: readonly DefaultEscalationPolicy[] = [
  {
    name: 'Unassigned issue',
    event: 'issue.unassigned',
    steps: [
      { afterMinutes: 2 * 60, target: { kind: 'subject-lead' }, action: NOTIFY },
      { afterMinutes: 24 * 60, target: { kind: 'lead-chain' }, action: NOTIFY },
      { afterMinutes: 72 * 60, target: { kind: 'org-role', role: 'owner' }, action: NOTIFY },
    ],
  },
  {
    name: 'Stalled issue',
    event: 'issue.stalled',
    steps: [
      { afterMinutes: 24 * 60, target: { kind: 'assignee' }, action: NOTIFY },
      { afterMinutes: 72 * 60, target: { kind: 'subject-lead' }, action: NOTIFY },
      { afterMinutes: 7 * 24 * 60, target: { kind: 'org-role', role: 'owner' }, action: NOTIFY },
    ],
  },
  {
    name: 'Pending approval',
    event: 'approval.pending',
    steps: [
      { afterMinutes: 60, target: { kind: 'subject-lead' }, action: NOTIFY },
      { afterMinutes: 8 * 60, target: { kind: 'org-role', role: 'admin' }, action: NOTIFY },
    ],
  },
];
