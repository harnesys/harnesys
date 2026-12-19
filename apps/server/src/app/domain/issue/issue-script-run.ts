import type {
  ScriptCommentMode,
  ScriptPhase,
  ScriptSettledOutcome,
  TriggerScript,
} from '@harnesys/contracts';

export type IssueScriptRunStatus = 'running' | ScriptSettledOutcome;

/** One execution of a board rule `run_script` action. */
export interface IssueScriptRun {
  id: string;
  orgId: string;
  boardId: string;
  issueId: string;
  ruleId: string | null;
  step: string;
  command: string;
  script: TriggerScript;
  phase: ScriptPhase;
  comment: ScriptCommentMode;
  verdicts: string[];
  requestedStatus: string;
  status: IssueScriptRunStatus;
  outcome: ScriptSettledOutcome | null;
  verdict: string | null;
  exitCode: number | null;
  durationMs: number | null;
  summary: string | null;
  diagnostics: unknown;
  stdoutTail: string | null;
  stderrTail: string | null;
  cwd: string | null;
  matchedRuleId: string | null;
  handledAt: string | null;
  idempotencyKey: string;
  createdAt: string;
  startedAt: string | null;
  settledAt: string | null;
  updatedAt: string;
}

export interface IssueScriptRunInsert {
  id: string;
  orgId: string;
  boardId: string;
  issueId: string;
  ruleId: string | null;
  step: string;
  command: string;
  script: TriggerScript;
  phase: ScriptPhase;
  comment: ScriptCommentMode;
  verdicts: string[];
  requestedStatus: string;
  idempotencyKey: string;
  createdAt: string;
  startedAt: string | null;
  updatedAt: string;
}

export interface IssueScriptRunSettle {
  outcome: ScriptSettledOutcome;
  verdict: string | null;
  exitCode: number | null;
  durationMs: number | null;
  summary: string | null;
  diagnostics: unknown;
  stdoutTail: string | null;
  stderrTail: string | null;
  cwd: string | null;
  settledAt: string;
  updatedAt: string;
}

const STATES = new Set<IssueScriptRunStatus>([
  'running',
  'completed',
  'failed',
  'timeout',
  'cancelled',
]);

export function isIssueScriptRunStatus(value: string): value is IssueScriptRunStatus {
  return STATES.has(value as IssueScriptRunStatus);
}
