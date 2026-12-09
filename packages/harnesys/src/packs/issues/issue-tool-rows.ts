import type { IssueAssigneeRef, IssueRecord } from '../../ports/issue-tracker.ts';

export interface IssueToolActorRef {
  id: string;
  kind: 'user' | 'agent';
  displayName: string;
  handle: string | null;
}

export interface IssueToolRow extends Omit<IssueRecord, 'assignee' | 'assignedBy' | 'createdBy'> {
  assignee: IssueToolActorRef | null;
  assignedBy: IssueToolActorRef | null;
  createdBy: IssueToolActorRef | null;
}

function toolActorRef(ref: IssueAssigneeRef | null): IssueToolActorRef | null {
  if (ref === null) {
    return null;
  }
  return {
    id: ref.id,
    kind: ref.kind,
    displayName: ref.displayName,
    handle: ref.handle ?? null,
  };
}

export function toIssueToolRow(row: IssueRecord): IssueToolRow {
  const { assignee, assignedBy, createdBy, ...rest } = row;
  return {
    ...rest,
    assignee: toolActorRef(assignee),
    assignedBy: toolActorRef(assignedBy ?? null),
    createdBy: toolActorRef(createdBy ?? null),
  };
}
