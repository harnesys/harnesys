import type {
  ActorRef,
  EscalationIssuePreview,
  IssueNudgeResponse,
  IssuePublic,
} from '@harnesys/contracts';
import type { IssueAssigneeRef, IssueRecord } from '../../ports/issue-tracker.ts';

export interface IssueToolActorRef extends IssueAssigneeRef {
  handle: string | null;
}

export interface IssueToolRow extends Omit<IssueRecord, 'assignee' | 'assignedBy' | 'createdBy'> {
  assignee: IssueToolActorRef | null;
  assignedBy: IssueToolActorRef | null;
  createdBy: IssueToolActorRef | null;
}

export type IssueToolPublicIssue = Omit<IssuePublic, 'assignee' | 'assignedBy' | 'createdBy'> & {
  assignee: IssueToolActorRef | null;
  assignedBy: IssueToolActorRef | null;
  createdBy: IssueToolActorRef | null;
};

export type IssueToolNudgeResponse = Omit<IssueNudgeResponse, 'issue'> & {
  issue: IssueToolPublicIssue;
};

export type IssueToolEscalationPreview = Omit<EscalationIssuePreview, 'targets'> & {
  targets: IssueToolActorRef[];
};

function toolActorRefOf(ref: IssueAssigneeRef): IssueToolActorRef {
  return {
    id: ref.id,
    kind: ref.kind,
    displayName: ref.displayName,
    handle: ref.handle ?? null,
  };
}

function toolActorRef(ref: IssueAssigneeRef | null): IssueToolActorRef | null {
  return ref === null ? null : toolActorRefOf(ref);
}

export function toIssueToolActorRefs(refs: readonly ActorRef[]): IssueToolActorRef[] {
  return refs.map(toolActorRefOf);
}

export function toIssueToolPublicIssue(issue: IssuePublic): IssueToolPublicIssue {
  const { assignee, assignedBy, createdBy, ...rest } = issue;
  return {
    ...rest,
    assignee: toolActorRef(assignee),
    assignedBy: toolActorRef(assignedBy),
    createdBy: toolActorRef(createdBy),
  };
}

export function toIssueToolNudgeResponse(response: IssueNudgeResponse): IssueToolNudgeResponse {
  return { ...response, issue: toIssueToolPublicIssue(response.issue) };
}

export function toIssueToolEscalationPreview(
  preview: EscalationIssuePreview,
): IssueToolEscalationPreview {
  return { ...preview, targets: toIssueToolActorRefs(preview.targets) };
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
