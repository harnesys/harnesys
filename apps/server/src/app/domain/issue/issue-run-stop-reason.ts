export type IssueRunStopReason =
  | { kind: 'card-closed'; statusLabel: string; actorLabel: string | null }
  | { kind: 'reassigned'; actorLabel: string | null }
  | { kind: 'unassigned'; actorLabel: string | null }
  | { kind: 'departed' }
  | { kind: 'issue-deleted' }
  | { kind: 'board-deleted' };

export function issueRunStopReasonText(reason: IssueRunStopReason): string {
  switch (reason.kind) {
    case 'card-closed':
      return `card moved to "${reason.statusLabel}"${by(reason.actorLabel)}`;
    case 'reassigned':
      return `issue reassigned${by(reason.actorLabel)}`;
    case 'unassigned':
      return `issue unassigned${by(reason.actorLabel)}`;
    case 'departed':
      return 'assignee departed';
    case 'issue-deleted':
      return 'issue deleted';
    case 'board-deleted':
      return 'issue board deleted';
  }
}

function by(label: string | null): string {
  return label === null ? '' : ` by ${label}`;
}
