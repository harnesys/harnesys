import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import {
  appendFireTrail,
  type IssueFireReason,
  type IssueRecord,
} from '../../domain/issue/issue.ts';
import type { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';

export const DEFAULT_MAX_RUNS_PER_STATUS = 10;

export function effectiveMaxRunsPerStatus(board: IssueBoardRecord, statusKey: string): number {
  const override = board.statuses.find((status) => status.key === statusKey)?.maxRunsPerStatus;
  if (override !== undefined && override !== null) {
    return override;
  }
  return board.maxRunsPerStatus ?? DEFAULT_MAX_RUNS_PER_STATUS;
}

export function runCapReachedText(attempts: number, statusKey: string): string {
  return `run cap reached: ${attempts} runs in ${statusKey}`;
}

export interface RunCapGateInput {
  orgId: string;
  issue: IssueRecord;
  board: IssueBoardRecord;
  statusKey: string;
  agentId: string;
  reason: IssueFireReason;
  ruleId?: string | null;
  explicit?: boolean;
  capGraceRuns?: number;
  journal?: IssueExecutionJournalPort;
  issues: IssueRepositoryPort;
  events: IssueEventsPort;
}

export type RunCapGateResult = { kind: 'cap-blocked'; notification: string } | null;

export async function enforceRunCap(input: RunCapGateInput): Promise<RunCapGateResult> {
  if (input.explicit === true || input.journal === undefined) {
    return null;
  }
  const grace =
    typeof input.capGraceRuns === 'number' &&
    Number.isFinite(input.capGraceRuns) &&
    input.capGraceRuns > 0
      ? Math.floor(input.capGraceRuns)
      : 0;
  const cap = effectiveMaxRunsPerStatus(input.board, input.statusKey) + grace;
  const attempts = await input.journal.getAttemptsSnapshot(
    input.orgId,
    input.issue.id,
    input.statusKey,
    input.issue.assigneeAgentId,
  );
  if (attempts.status < cap) {
    return null;
  }
  const notification = runCapReachedText(attempts.status, input.statusKey);
  if (input.issue.blockedReason !== notification) {
    const now = new Date().toISOString();
    const updated = await input.issues.update(input.orgId, input.issue.id, {
      blockedReason: notification,
      fireTrail: appendFireTrail(input.issue.fireTrail, {
        agentId: input.agentId,
        statusKey: input.statusKey,
        ...(input.ruleId ? { ruleId: input.ruleId } : {}),
        reason: input.reason,
        outcome: 'suppressed',
        reasonCode: 'cap-reached',
        error: notification,
        at: now,
      }),
      updatedAt: now,
    });
    input.events.emit(input.orgId, { type: 'issue', issue: updated });
  }
  return { kind: 'cap-blocked', notification };
}
