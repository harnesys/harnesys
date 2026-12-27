import type { GetIssueResponse, UpdateIssueBody } from '@harnesys/contracts';
import type { IssueRecord, IssueType } from '@harnesys/studio-shared';

export interface IssueFormDraft {
  title: string;
  description: string;
  statusKey: string;
  priority: number;
  type: IssueType;
  labels: string[];
  startDate: string | null;
  dueDate: string | null;
  sourceId: string;
  branch: string | null;
}

/** Matches the REST/tool create default (Medium). */
export const ISSUE_DRAFT_DEFAULT_PRIORITY = 3;
export const ISSUE_DRAFT_DEFAULT_TYPE: IssueType = 'task';
export const NEW_ISSUE_TITLE = 'New issue';

export function emptyIssueDraft(statusKey = ''): IssueFormDraft {
  return {
    title: '',
    description: '',
    statusKey,
    priority: ISSUE_DRAFT_DEFAULT_PRIORITY,
    type: ISSUE_DRAFT_DEFAULT_TYPE,
    labels: [],
    startDate: null,
    dueDate: null,
    sourceId: '',
    branch: null,
  };
}

export function draftFromIssue(issue: IssueRecord): IssueFormDraft {
  return {
    title: issue.title,
    description: issue.description,
    statusKey: issue.statusKey,
    priority: issue.priority,
    type: issue.type,
    labels: [...issue.labels],
    startDate: issue.startDate,
    dueDate: issue.dueDate,
    sourceId: issue.sourceId ?? '',
    branch: issue.branch,
  };
}

export function draftFromRecord(issue: IssueRecord): IssueFormDraft {
  return draftFromIssue(issue);
}

export function isPristineDraft(
  issue: IssueRecord,
  seed: IssueRecord,
  draft: IssueFormDraft,
  detail: GetIssueResponse | null,
): boolean {
  if (
    issue.statusKey !== seed.statusKey ||
    issue.assigneeActorId !== seed.assigneeActorId ||
    issue.boardId !== seed.boardId ||
    issue.sourceId !== seed.sourceId ||
    issue.branch !== seed.branch ||
    draft.statusKey !== seed.statusKey
  ) {
    return false;
  }
  if (Object.keys(draftDiff(seed, draft)).length > 0) {
    return false;
  }
  if (!detail) {
    return true;
  }
  return (
    detail.attachments.length === 0 &&
    detail.subtasks.length === 0 &&
    detail.dependencies.length === 0 &&
    detail.dependents.length === 0 &&
    detail.comments.length === 0 &&
    detail.worktree === null &&
    detail.execution === null
  );
}

export function draftDiff(issue: IssueRecord, draft: IssueFormDraft): UpdateIssueBody {
  const body: UpdateIssueBody = {};
  const title = draft.title.trim();
  if (title && title !== issue.title) {
    body.title = title;
  }
  if (draft.description !== issue.description) {
    body.description = draft.description;
  }
  if (draft.priority !== issue.priority) {
    body.priority = draft.priority;
  }
  if (draft.type !== issue.type) {
    body.type = draft.type;
  }
  if (draft.labels.join() !== issue.labels.join()) {
    body.labels = draft.labels;
  }
  if (draft.startDate !== issue.startDate) {
    body.startDate = draft.startDate;
  }
  if (draft.dueDate !== issue.dueDate) {
    body.dueDate = draft.dueDate;
  }
  if ((draft.sourceId || null) !== issue.sourceId) {
    body.sourceId = draft.sourceId || null;
  }
  const branch = draft.branch?.trim() || null;
  if (branch !== issue.branch) {
    body.branch = branch;
  }
  return body;
}
