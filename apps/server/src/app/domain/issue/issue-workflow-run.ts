import type {
  ScriptCommentMode,
  ScriptPhase,
  WorkflowOutcome,
} from '@harnesys/contracts';

export type IssueWorkflowRunStatus = 'running' | WorkflowOutcome;

/** One execution of a board rule `run_workflow` action or an issue card Run workflow request. */
export interface IssueWorkflowRun {
  id: string;
  orgId: string;
  boardId: string;
  issueId: string;
  ruleId: string | null;
  step: string;
  phase: ScriptPhase;
  workflowId: string;
  workflowVersionId: string;
  workflowVersion: number | null;
  workflowName: string | null;
  runId: string;
  requestedStatus: string;
  status: IssueWorkflowRunStatus;
  outcome: WorkflowOutcome | null;
  verdict: string | null;
  result: unknown;
  error: string | null;
  matchedRuleId: string | null;
  handledAt: string | null;
  idempotencyKey: string;
  comment: ScriptCommentMode;
  verdicts: string[];
  createdAt: string;
  updatedAt: string;
}

export interface IssueWorkflowRunInsert {
  id: string;
  orgId: string;
  boardId: string;
  issueId: string;
  ruleId: string | null;
  step: string;
  phase: ScriptPhase;
  workflowId: string;
  workflowVersionId: string;
  workflowVersion: number | null;
  workflowName: string | null;
  runId: string;
  requestedStatus: string;
  idempotencyKey: string;
  comment?: ScriptCommentMode;
  verdicts?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface IssueWorkflowRunSettle {
  outcome: WorkflowOutcome;
  verdict: string | null;
  result: unknown;
  error: string | null;
  settledAt: string;
  updatedAt: string;
}

export class ActiveIssueWorkflowStepConflict extends Error {
  constructor(
    readonly orgId: string,
    readonly issueId: string,
    readonly step: string,
  ) {
    super(
      `issue workflow step "${step}" is already running on issue ${issueId} in org ${orgId}`,
    );
    this.name = 'ActiveIssueWorkflowStepConflict';
  }
}

const STATUSES = new Set<IssueWorkflowRunStatus>([
  'running',
  'completed',
  'failed',
  'timeout',
  'cancelled',
]);

export function isIssueWorkflowRunStatus(value: string): value is IssueWorkflowRunStatus {
  return STATUSES.has(value as IssueWorkflowRunStatus);
}
