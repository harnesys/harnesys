import type { IssueInactiveReason, IssueReason } from '@harnesys/contracts';
import type { IssueRecord } from '@harnesys/studio-shared';

export type ReasonSeverity = 'success' | 'warning' | 'attention' | 'active' | 'neutral';

export type IssueRowWithReason = IssueRecord & { reason?: IssueReason | null };

export function issueReason(issue: IssueRecord): IssueReason | null {
  return (issue as IssueRowWithReason).reason ?? null;
}

export function capacityWaitReason(reason: IssueReason | null | undefined): string | null {
  if (reason?.code !== 'capacity') {
    return null;
  }
  return reason.detail ?? 'Queued until a run slot frees';
}

const REASON_SEVERITY: Record<IssueInactiveReason, ReasonSeverity> = {
  running: 'active',
  done: 'success',
  'completed-awaiting-transition': 'warning',
  'failed-no-rule': 'attention',
  'blocked-by-guard': 'attention',
  'waiting-blockers': 'attention',
  'cap-reached': 'attention',
  capacity: 'neutral',
  'no-rule-matched': 'neutral',
  'same-assignee': 'neutral',
  'assignee-is-human': 'neutral',
  'status-not-started': 'neutral',
};

export function reasonSeverity(code: IssueInactiveReason): ReasonSeverity {
  return REASON_SEVERITY[code];
}
