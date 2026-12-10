import type {
  EscalationActionKind,
  EscalationEventKind,
  EscalationEventState,
  EscalationStepPublic,
  EscalationTargetKind,
} from '@harnesys/contracts';

export const ESCALATION_EVENT_OPTIONS: readonly EscalationEventKind[] = [
  'issue.unassigned',
  'issue.stalled',
  'issue.overdue',
  'approval.pending',
];

export const ESCALATION_TARGET_KIND_OPTIONS: readonly EscalationTargetKind[] = [
  'subject-lead',
  'assignee',
  'assignee-department-lead',
  'department-lead',
  'lead-chain',
  'org-role',
  'department-members',
  'actor',
];

export const ESCALATION_ACTION_KIND_OPTIONS: readonly EscalationActionKind[] = [
  'notify',
  'assign',
  'set_status',
];

const EVENT_LABELS: Record<EscalationEventKind, string> = {
  'issue.unassigned': 'Issue unassigned',
  'issue.stalled': 'Issue stalled',
  'issue.overdue': 'Issue overdue',
  'approval.pending': 'Approval pending',
  'issue.status_aged': 'Issue aged in status',
};

export function escalationEventLabel(event: EscalationEventKind): string {
  return EVENT_LABELS[event];
}

const TARGET_KIND_LABELS: Record<EscalationTargetKind, string> = {
  'subject-lead': 'Subject lead',
  assignee: 'Current assignee',
  'assignee-department-lead': "Assignee's unit lead",
  'department-lead': 'Unit lead',
  'lead-chain': 'Lead chain',
  'org-role': 'Org role',
  'department-members': 'Unit members',
  actor: 'Specific actor',
};

export function escalationTargetKindLabel(kind: EscalationTargetKind): string {
  return TARGET_KIND_LABELS[kind];
}

const ACTION_KIND_LABELS: Record<EscalationActionKind, string> = {
  notify: 'Notify',
  assign: 'Assign issue',
  set_status: 'Set status',
};

export function escalationActionKindLabel(kind: EscalationActionKind): string {
  return ACTION_KIND_LABELS[kind];
}

const EVENT_STATE_LABELS: Record<EscalationEventState, string> = {
  claimed: 'Claimed',
  done: 'Done',
  skipped: 'Skipped',
  failed: 'Failed',
};

export function escalationEventStateLabel(state: EscalationEventState): string {
  return EVENT_STATE_LABELS[state];
}

export function escalationEventStateTone(
  state: EscalationEventState,
): 'neutral' | 'ok' | 'warn' | 'danger' {
  switch (state) {
    case 'claimed':
      return 'neutral';
    case 'done':
      return 'ok';
    case 'skipped':
      return 'warn';
    case 'failed':
      return 'danger';
  }
}

export function formatEscalationOffset(minutes: number): string {
  if (!Number.isFinite(minutes)) {
    return 'at an invalid offset';
  }
  if (minutes === 0) {
    return 'at the anchor';
  }
  const magnitude = Math.abs(minutes);
  let unit: string;
  if (magnitude % 1440 === 0) {
    unit = `${magnitude / 1440} d`;
  } else if (magnitude % 60 === 0) {
    unit = `${magnitude / 60} h`;
  } else {
    unit = `${magnitude} min`;
  }
  return minutes > 0 ? `after ${unit}` : `${unit} before the due date`;
}

export function escalationStepDueAt(
  anchorAt: string | null,
  step: EscalationStepPublic | null,
): Date | null {
  if (anchorAt === null || step === null) {
    return null;
  }
  const anchorMs = Date.parse(anchorAt);
  if (!Number.isFinite(anchorMs)) {
    return null;
  }
  return new Date(anchorMs + step.afterMinutes * 60_000);
}

export function escalationStepActionLabel(step: EscalationStepPublic): string {
  return step.action.kind === 'set_status'
    ? `Set status to ${step.action.statusKey}`
    : escalationActionKindLabel(step.action.kind);
}

export function escalationTargetIsSingleActor(kind: EscalationTargetKind): boolean {
  return (
    kind === 'subject-lead' ||
    kind === 'assignee-department-lead' ||
    kind === 'department-lead' ||
    kind === 'lead-chain' ||
    kind === 'actor'
  );
}

export function escalationTargetAllowedForEvent(
  event: EscalationEventKind,
  kind: EscalationTargetKind,
): boolean {
  if (event === 'approval.pending') {
    return kind !== 'assignee' && kind !== 'assignee-department-lead';
  }
  return true;
}

export function escalationActionAllowedForEvent(
  event: EscalationEventKind,
  kind: EscalationActionKind,
): boolean {
  return event === 'approval.pending' ? kind === 'notify' : true;
}

export function escalationActionAllowedForTarget(
  kind: EscalationActionKind,
  targetKind: EscalationTargetKind,
): boolean {
  return kind !== 'assign' || escalationTargetIsSingleActor(targetKind);
}
