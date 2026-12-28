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
  IssueCap,
  IssueDependencyPublic,
  IssueDispatchState,
  IssueEscalationWatch,
  IssueFireSuppression,
  IssueFireTrailEntry,
  IssueInactiveReason,
  IssueLastRun,
  IssueNext,
  IssueNudgeOutcome,
  IssueNudgeResponse,
  IssuePublic,
  IssueScriptRunPublic,
  IssueVerdict,
  IssueVerdictResult,
  IssueWorkflowRunPublic,
  RuleAction,
  RuleCondition,
  RuleSkipReason,
  RuleTrace,
  RuleTrigger,
  StatusCategory,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../domain/pack.ts';
import type {
  IssueAttachmentRecord,
  IssueBoardCreateInput,
  IssueBoardRecord,
  IssueBoardUpdateInput,
  IssueCommentRecord,
  IssueDependencyRecord,
  IssueDependencyType,
  IssueLabelCreateInput,
  IssueLabelRecord,
} from './issue-board.ts';
import type {
  AssigneeKind,
  IssueAssignInput,
  IssueCreateInput,
  IssueGetOptions,
  IssueListFilter,
  IssueMoveInput,
  IssueSourceAttachmentInput,
  IssueType,
  IssueUpdateInput,
} from './issue-tracker-inputs.ts';

export type {
  BoardTemplateKey,
  IssueAttachmentRecord,
  IssueBoardCreateInput,
  IssueBoardRecord,
  IssueBoardUpdateInput,
  IssueCommentRecord,
  IssueDependencyRecord,
  IssueDependencyType,
  IssueLabelCreateInput,
  IssueLabelRecord,
} from './issue-board.ts';
export type {
  AssigneeKind,
  IssueAssignInput,
  IssueCreateInput,
  IssueListDir,
  IssueListFilter,
  IssueListSort,
  IssueMoveInput,
  IssueSourceAttachmentInput,
  IssueType,
  IssueUpdateInput,
} from './issue-tracker-inputs.ts';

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
  IssueCap,
  IssueDependencyPublic,
  IssueDispatchState,
  IssueFireSuppression,
  IssueInactiveReason,
  IssueLastRun,
  IssueNext,
  IssueNudgeResponse,
  IssuePublic,
  RuleAction,
  RuleCondition,
  RuleSkipReason,
  RuleTrace,
  RuleTrigger,
  StatusCategory,
};
export interface IssueAssigneeRef {
  id: string;
  kind: 'user' | 'agent';
  displayName: string;
  handle?: string | null;
}
export interface IssueRecordWorktree {
  branch: string;
  path: string;
}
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
  startDate: string | null;
  dueDate: string | null;
  closedAt: string | null;
  fireTrail: IssueFireTrailEntry[];
  blockedReason?: string | null;
  retryAt?: string | null;
  sourceName: string | null;
  sourcePath: string | null;
  workspaceSubpath: string | null;
  branch: string | null;
  worktreeOnStatus: string | null;
  worktree: IssueRecordWorktree | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  statusEnteredAt?: string | null;
  clientKey?: string | null;
  inStatusSince?: string | null;
  reason?: { code: IssueInactiveReason; detail?: string } | null;
  next?: IssueNext;
  cap?: IssueCap;
  attemptsByStatus?: Record<string, number>;
  attemptsByAssignee?: Record<string, number>;
  lastRun?: IssueLastRun | null;
  dependencies?: IssueDependencyPublic[];
}
export interface IssueDetail {
  issue: IssueRecord;
  comments: IssueCommentRecord[];
  subtasks: IssueRecord[];
  dependencies: IssueDependencyRecord[];
  dependents: IssueDependencyRecord[];
  attachments: IssueAttachmentRecord[];
  rules: BoardRuleRecord[];
  escalation: IssueEscalationWatch | null;
  lastEscalation: EscalationEventPublic | null;
  scriptRuns: IssueScriptRunPublic[];
  workflowRuns?: IssueWorkflowRunPublic[];
}
export interface IssueSourceSummary {
  name: string;
  path: string | null;
  pathKind: 'local' | 'remote' | null;
  defaultBranch: string | null;
  isDefault: boolean;
  host: string | null;
  hostUnavailable: boolean;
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
  /** false = an existing card was returned because clientKey already exists on the board. */
  created?: boolean;
  fireSuppressed?: IssueFireSuppression;
  ruleTrace?: RuleTrace;
}

export interface IssueNudgeResult {
  issue: IssueRecord | IssuePublic;
  outcome: IssueNudgeOutcome;
  retryAt: string | null;
  message: string | null;
}

export type IssueRedispatchResult = Omit<IssueNudgeResult, 'issue'> & { issue: IssueRecord };

export interface IssueVerdictInput {
  runId: string;
  verdict: IssueVerdict;
  note?: string;
}

export interface IssueTrackerPort {
  listBoards(scope: CapabilityScope): Promise<IssueBoardRecord[]>;
  listSources(scope: CapabilityScope): Promise<IssueSourceSummary[]>;
  list(scope: CapabilityScope, filter?: IssueListFilter): Promise<IssueRecord[]>;
  get(scope: CapabilityScope, issueId: string, options?: IssueGetOptions): Promise<IssueDetail>;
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
  previewBoardRule(
    scope: CapabilityScope,
    boardId: string,
    issueId: string,
    input: BoardRuleInput,
    ruleId?: string,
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
  nudge(scope: CapabilityScope, issueId: string): Promise<IssueNudgeResult>;
  redispatch(
    scope: CapabilityScope,
    issueId: string,
    agentId?: string,
  ): Promise<IssueRedispatchResult>;
  comment(scope: CapabilityScope, issueId: string, body: string): Promise<IssueCommentRecord>;
  recordVerdict(
    scope: CapabilityScope,
    issueId: string,
    input: IssueVerdictInput,
  ): Promise<IssueVerdictResult>;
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
