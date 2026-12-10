import type { IssueInactiveReason, IssueReason } from '@harnesys/contracts';
import type { IssueRecord } from '@harnesys/studio-shared';

export type ReasonSeverity = 'success' | 'warning' | 'attention' | 'active' | 'neutral';

export type IssueRowWithReason = IssueRecord & { reason?: IssueReason | null };

export function issueReason(issue: IssueRecord): IssueReason | null {
  return (issue as IssueRowWithReason).reason ?? null;
}

const REASON_SEVERITY: Record<IssueInactiveReason, ReasonSeverity> = {
  running: 'active',
  done: 'success',
  'completed-awaiting-transition': 'warning',
  'failed-no-rule': 'attention',
  'blocked-by-guard': 'attention',
  'waiting-blockers': 'attention',
  'cap-reached': 'attention',
  'no-rule-matched': 'neutral',
  'same-assignee': 'neutral',
  'assignee-is-human': 'neutral',
  'status-not-started': 'neutral',
};

export function reasonSeverity(code: IssueInactiveReason): ReasonSeverity {
  return REASON_SEVERITY[code];
}

export interface NodeStuckCounts {
  stuck: number;
  capReached: number;
}

export function nodeStuckCounts(issues: IssueRecord[]): NodeStuckCounts {
  let stuck = 0;
  let capReached = 0;
  for (const issue of issues) {
    const reason = issueReason(issue);
    if (!reason) {
      continue;
    }
    const severity = REASON_SEVERITY[reason.code];
    if (reason.code === 'cap-reached') {
      capReached += 1;
    }
    if (severity === 'warning' || severity === 'attention') {
      stuck += 1;
    }
  }
  return { stuck, capReached };
}
