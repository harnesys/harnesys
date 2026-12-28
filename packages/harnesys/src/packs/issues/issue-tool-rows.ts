import type { ActorRef, EscalationIssuePreview, IssuePublic } from '@harnesys/contracts';
import type {
  IssueAssigneeRef,
  IssueNudgeResult,
  IssueRecord,
  IssueRedispatchResult,
} from '../../ports/issue-tracker.ts';

export interface IssueToolActorRef extends IssueAssigneeRef {
  handle: string | null;
}

export interface IssueToolRow extends Omit<IssueRecord, 'assignee' | 'assignedBy' | 'createdBy'> {
  assignee: IssueToolActorRef | null;
  assignedBy: IssueToolActorRef | null;
  createdBy: IssueToolActorRef | null;
}

export type IssueToolNudgeResponse = Omit<IssueNudgeResult, 'issue'> & {
  issue: IssueToolRow;
};

export type IssueToolRedispatchResponse = Omit<IssueRedispatchResult, 'issue'> & {
  issue: IssueToolRow;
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

function recordOfToolIssue(issue: IssueRecord | IssuePublic): IssueRecord {
  if (!('sourceId' in issue)) {
    return issue;
  }
  const sanitized = { ...issue };
  delete (sanitized as { sourceId?: unknown }).sourceId;
  return {
    ...sanitized,
    assigneeAgentId:
      issue.assignee?.kind === 'agent' && issue.dispatch.kind === 'agent'
        ? issue.dispatch.agentId
        : null,
    sourceName: null,
    sourcePath: null,
    worktree:
      issue.worktree === null ? null : { branch: issue.worktree.branch, path: issue.worktree.path },
  };
}

export function toIssueToolNudgeResponse(response: IssueNudgeResult): IssueToolNudgeResponse {
  return { ...response, issue: toIssueToolRow(recordOfToolIssue(response.issue)) };
}

export function toIssueToolRedispatchResponse(
  response: IssueRedispatchResult,
): IssueToolRedispatchResponse {
  return { ...response, issue: toIssueToolRow(recordOfToolIssue(response.issue)) };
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
