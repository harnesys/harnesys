import type {
  AssignmentTarget,
  BoardRuleInput,
  BoardRulePreview,
  BoardRule as BoardRuleRecord,
  BoardStatus,
  BoardStatusInput,
  EscalationEventKind,
  EscalationEventPublic,
  EscalationIssuePreview,
  EscalationPolicySummary,
  EscalationStepPublic,
  IssueDispatchState,
  IssueFireSuppression,
  IssueNudgeResponse,
  RuleAction,
  RuleCondition,
  RuleSkipReason,
  RuleTrace,
  RuleTrigger,
  StatusCategory,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../domain/pack.ts';
import type {
  IssueBoardCreateInput,
  IssueBoardRecord,
  IssueBoardUpdateInput,
  IssueLabelCreateInput,
  IssueLabelRecord,
} from './issue-board.ts';

export type {
  BoardTemplateKey,
  IssueBoardCreateInput,
  IssueBoardRecord,
  IssueBoardUpdateInput,
  IssueLabelCreateInput,
  IssueLabelRecord,
} from './issue-board.ts';

export type {
  AssignmentTarget,
  BoardRuleInput,
  BoardRulePreview,
  BoardRuleRecord,
  BoardStatus,
  BoardStatusInput,
  EscalationEventKind,
  EscalationEventPublic,
  EscalationIssuePreview,
  EscalationPolicySummary,
  EscalationStepPublic,
  IssueDispatchState,
  IssueFireSuppression,
  IssueNudgeResponse,
  RuleAction,
  RuleCondition,
  RuleSkipReason,
  RuleTrace,
  RuleTrigger,
  StatusCategory,
};
export type AssigneeKind = 'user' | 'agent' | 'none';
export interface IssueAssigneeRef {
  id: string;
  kind: 'user' | 'agent';
  displayName: string;
  handle?: string | null;
}
export type IssueType = 'task' | 'bug' | 'research' | 'feature' | 'improvement' | 'review';
export type IssueDependencyType = 'blocks' | 'relates' | 'duplicate';
export interface IssueRecord {
  id: string;
  boardId: string;
  title: string;
  description: string;
  statusKey: string;
  priority: number;
  type: IssueType;
  assigneeAgentId: string | null;
  assigneeActorId: string | null;
  assigneeKind: AssigneeKind;
  assignee: IssueAssigneeRef | null;
  assignedBy?: IssueAssigneeRef | null;
  createdBy?: IssueAssigneeRef | null;
  dispatch: IssueDispatchState;
  labels: string[];
  parentIssueId: string | null;
  dueDate: string | null;
  closedAt: string | null;
  fireTrail: Array<{
    agentId: string;
    statusKey: string;
    ruleId?: string;
    reason: 'rule' | 'override';
    outcome?: 'fired' | 'thread-busy' | 'failed' | 'suppressed';
    error?: string;
    retryAt?: string;
    at: string;
  }>;
  blockedReason?: string | null;
  retryAt?: string | null;
  sourceId: string | null;
  workspaceSubpath: string | null;
  branch: string | null;
  worktreeOnStatus: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface IssueCommentRecord {
  id: string;
  issueId: string;
  authorType: 'human' | 'agent';
  authorAgentId: string | null;
  body: string;
  createdAt: string;
}
export interface IssueDependencyRecord {
  issueId: string;
  dependsOnIssueId: string;
  type: IssueDependencyType;
  createdAt: string;
}
export interface IssueAttachmentRecord {
  id: string;
  issueId: string;
  kind: 'file' | 'source';
  name: string;
  mediaType: string;
  kindMedia: 'image' | 'audio' | 'video' | 'file';
  sizeBytes: number;
  sourceId: string | null;
  sourcePath: string | null;
  createdAt: string;
}
export interface IssueDetail {
  issue: IssueRecord;
  comments: IssueCommentRecord[];
  subtasks: IssueRecord[];
  dependencies: IssueDependencyRecord[];
  dependents: IssueDependencyRecord[];
  attachments: IssueAttachmentRecord[];
  rules: BoardRuleRecord[];
}
export interface IssueCreateInput {
  boardId: string;
  title: string;
  description?: string;
  statusKey?: string;
  priority?: number;
  type?: IssueType;
  labels?: string[];
  assigneeActorId?: string | null;
  assigneeAgentId?: string | null;
  parentIssueId?: string;
  dueDate?: string | null;
  dependencies?: Array<{ dependsOnIssueId: string; type?: IssueDependencyType }>;
  sourceId?: string;
  workspaceSubpath?: string;
  branch?: string;
  worktreeOnStatus?: string;
}
export interface IssueUpdateInput {
  boardId?: string;
  title?: string;
  description?: string;
  priority?: number;
  type?: IssueType;
  labels?: string[];
  assigneeActorId?: string | null;
  assigneeAgentId?: string | null;
  dueDate?: string | null;
  sourceId?: string | null;
  workspaceSubpath?: string | null;
  branch?: string | null;
  worktreeOnStatus?: string | null;
}
export interface IssueSourceSummary {
  id: string;
  name: string;
  kind: 'git' | 'folder';
  defaultBranch: string | null;
  isWorkspace: boolean;
}
export interface IssueMoveInput {
  to: string;
  assigneeActorId?: string | null;
  assigneeAgentId?: string | null;
  comment?: string;
}
export interface IssueAssignInput {
  target: AssignmentTarget;
  note?: string;
  stopActiveRun?: boolean;
}
export interface IssueEscalationPreviewInput {
  event?: EscalationEventKind;
}
export interface IssueEscalationFireInput {
  event?: EscalationEventKind;
  confirm: true;
  advance?: boolean;
}

export interface IssueEscalationNoPendingStep {
  reason: string;
  options: string[];
  policyId: string | null;
  event: EscalationEventKind | null;
  anchorAt: string | null;
}
export type IssueEscalationFireResult =
  | {
      fired: true;
      preview: EscalationIssuePreview;
      event: EscalationEventPublic;
      skipped?: EscalationEventPublic[];
    }
  | {
      fired: false;
      preview: EscalationIssuePreview;
      noPendingStep: IssueEscalationNoPendingStep;
    };

export interface IssueTransitionResult extends IssueRecord {
  fireSuppressed?: IssueFireSuppression;
  ruleTrace?: RuleTrace;
}

export type IssueListSort = 'createdAt' | 'updatedAt' | 'priority' | 'title';
export type IssueListDir = 'asc' | 'desc';
export interface IssueListFilter {
  boardId?: string;
  statusKey?: string;
  assigneeActorId?: string;
  assigneeKind?: AssigneeKind;
  assigneeAgentId?: string;
  labelId?: string;
  priority?: number;
  type?: IssueType;
  includeArchived?: boolean;
  sort?: IssueListSort;
  dir?: IssueListDir;
}
export interface IssueSourceAttachmentInput {
  sourceId: string;
  sourcePath: string;
  name?: string;
}
export interface IssueTrackerPort {
  listBoards(scope: CapabilityScope): Promise<IssueBoardRecord[]>;
  listSources(scope: CapabilityScope): Promise<IssueSourceSummary[]>;
  list(scope: CapabilityScope, filter?: IssueListFilter): Promise<IssueRecord[]>;
  get(scope: CapabilityScope, issueId: string): Promise<IssueDetail>;
  create(scope: CapabilityScope, input: IssueCreateInput): Promise<IssueTransitionResult>;
  update(scope: CapabilityScope, issueId: string, patch: IssueUpdateInput): Promise<IssueRecord>;
  archive(scope: CapabilityScope, issueId: string, archived: boolean): Promise<IssueRecord>;
  move(
    scope: CapabilityScope,
    issueId: string,
    input: IssueMoveInput,
  ): Promise<IssueTransitionResult>;
  previewMove(
    scope: CapabilityScope,
    issueId: string,
    input: IssueMoveInput,
  ): Promise<BoardRulePreview>;
  assign(
    scope: CapabilityScope,
    issueId: string,
    input: IssueAssignInput,
  ): Promise<IssueTransitionResult>;
  previewEscalation(
    scope: CapabilityScope,
    issueId: string,
    input?: IssueEscalationPreviewInput,
  ): Promise<EscalationIssuePreview>;
  fireEscalation(
    scope: CapabilityScope,
    issueId: string,
    input: IssueEscalationFireInput,
  ): Promise<IssueEscalationFireResult>;
  nudge(scope: CapabilityScope, issueId: string): Promise<IssueNudgeResponse>;
  redispatch(scope: CapabilityScope, issueId: string, agentId?: string): Promise<IssueRecord>;
  comment(scope: CapabilityScope, issueId: string, body: string): Promise<IssueCommentRecord>;
  addDependency(
    scope: CapabilityScope,
    issueId: string,
    dependsOnIssueId: string,
    type?: IssueDependencyType,
  ): Promise<void>;
  removeDependency(
    scope: CapabilityScope,
    issueId: string,
    dependsOnIssueId: string,
  ): Promise<void>;
  addSourceAttachment(
    scope: CapabilityScope,
    issueId: string,
    input: IssueSourceAttachmentInput,
  ): Promise<IssueAttachmentRecord>;
  listLabels(scope: CapabilityScope): Promise<IssueLabelRecord[]>;
  createLabel(scope: CapabilityScope, input: IssueLabelCreateInput): Promise<IssueLabelRecord>;
  createBoard(scope: CapabilityScope, input: IssueBoardCreateInput): Promise<IssueBoardRecord>;
  updateBoard(
    scope: CapabilityScope,
    boardId: string,
    patch: IssueBoardUpdateInput,
  ): Promise<IssueBoardRecord>;
  addBoardStatus(
    scope: CapabilityScope,
    boardId: string,
    input: BoardStatusInput,
  ): Promise<IssueBoardRecord>;
  updateBoardStatus(
    scope: CapabilityScope,
    boardId: string,
    statusKey: string,
    input: BoardStatusInput,
  ): Promise<IssueBoardRecord>;
  removeBoardStatus(
    scope: CapabilityScope,
    boardId: string,
    statusKey: string,
  ): Promise<IssueBoardRecord>;
  reorderBoardStatuses(
    scope: CapabilityScope,
    boardId: string,
    order: string[],
  ): Promise<IssueBoardRecord>;
  setBoardArchive(
    scope: CapabilityScope,
    boardId: string,
    archived: boolean,
  ): Promise<IssueBoardRecord>;
  deleteBoard(scope: CapabilityScope, boardId: string): Promise<void>;
  deleteLabel(scope: CapabilityScope, labelId: string): Promise<void>;
  saveBoardRule(
    scope: CapabilityScope,
    boardId: string,
    input: BoardRuleInput,
    ruleId?: string,
  ): Promise<IssueBoardRecord>;
  deleteBoardRule(scope: CapabilityScope, boardId: string, ruleId: string): Promise<void>;
}
