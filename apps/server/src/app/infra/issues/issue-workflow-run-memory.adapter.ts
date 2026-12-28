import { Injectable } from '@harnesys/brix';
import {
  ActiveIssueWorkflowStepConflict,
  type IssueWorkflowRun,
  type IssueWorkflowRunInsert,
  type IssueWorkflowRunSettle,
} from '../../domain/issue/issue-workflow-run.ts';
import { IssueWorkflowRunRepositoryPort } from '../../domain/issue/issue-workflow-run-repository.port.ts';

/**
 * In-memory repository used by tests and as a fallback before the `issue_workflow_runs`
 * SQL migration lands (G2). Mirrors the planned partial unique index
 * `(org_id, issue_id, step) WHERE status='running'` and the idempotency key uniqueness.
 */
@Injectable()
export class IssueWorkflowRunMemoryAdapter extends IssueWorkflowRunRepositoryPort {
  readonly rows = new Map<string, IssueWorkflowRun>();
  private seq = 0;

  async insert(rec: IssueWorkflowRunInsert): Promise<IssueWorkflowRun> {
    for (const row of this.rows.values()) {
      if (row.orgId !== rec.orgId) {
        continue;
      }
      if (row.idempotencyKey === rec.idempotencyKey) {
        throw new Error(
          `issue workflow run with idempotency key ${rec.idempotencyKey} already exists`,
        );
      }
      if (row.status === 'running' && row.issueId === rec.issueId && row.step === rec.step) {
        throw new ActiveIssueWorkflowStepConflict(rec.orgId, rec.issueId, rec.step);
      }
    }
    const row: IssueWorkflowRun = {
      id: rec.id,
      orgId: rec.orgId,
      boardId: rec.boardId,
      issueId: rec.issueId,
      ruleId: rec.ruleId,
      step: rec.step,
      phase: rec.phase,
      workflowId: rec.workflowId,
      workflowVersionId: rec.workflowVersionId,
      workflowVersion: rec.workflowVersion,
      workflowName: rec.workflowName,
      runId: rec.runId,
      requestedStatus: rec.requestedStatus,
      status: 'running',
      outcome: null,
      verdict: null,
      result: null,
      error: null,
      matchedRuleId: null,
      handledAt: null,
      idempotencyKey: rec.idempotencyKey,
      comment: rec.comment ?? 'always',
      verdicts: rec.verdicts === undefined ? [] : [...rec.verdicts],
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
    };
    this.rows.set(row.id, row);
    this.seq += 1;
    return { ...row, verdicts: [...row.verdicts] };
  }

  async settle(
    orgId: string,
    id: string,
    patch: IssueWorkflowRunSettle,
  ): Promise<IssueWorkflowRun | undefined> {
    const row = this.rows.get(id);
    if (row === undefined || row.orgId !== orgId || row.status !== 'running') {
      return undefined;
    }
    const next: IssueWorkflowRun = {
      ...row,
      status: patch.outcome,
      outcome: patch.outcome,
      verdict: patch.verdict,
      result: patch.result,
      error: patch.error,
      updatedAt: patch.updatedAt,
    };
    this.rows.set(id, next);
    return { ...next, verdicts: [...next.verdicts] };
  }

  async setMatchedRule(
    orgId: string,
    id: string,
    ruleId: string | null,
    updatedAt: string,
  ): Promise<void> {
    const row = this.rows.get(id);
    if (row === undefined || row.orgId !== orgId) {
      return;
    }
    this.rows.set(id, { ...row, matchedRuleId: ruleId, updatedAt });
  }

  async markHandled(orgId: string, id: string, updatedAt: string): Promise<void> {
    const row = this.rows.get(id);
    if (row === undefined || row.orgId !== orgId || row.handledAt !== null) {
      return;
    }
    this.rows.set(id, { ...row, handledAt: updatedAt, updatedAt });
  }

  async findById(orgId: string, id: string): Promise<IssueWorkflowRun | undefined> {
    const row = this.rows.get(id);
    return row === undefined || row.orgId !== orgId ? undefined : this.copy(row);
  }

  async findByIdempotencyKey(
    orgId: string,
    idempotencyKey: string,
  ): Promise<IssueWorkflowRun | undefined> {
    const row = [...this.rows.values()].find(
      (entry) => entry.orgId === orgId && entry.idempotencyKey === idempotencyKey,
    );
    return row === undefined ? undefined : this.copy(row);
  }

  async findByRunId(orgId: string, runId: string): Promise<IssueWorkflowRun | undefined> {
    const row = [...this.rows.values()].find(
      (entry) => entry.orgId === orgId && entry.runId === runId,
    );
    return row === undefined ? undefined : this.copy(row);
  }

  async listByIssue(orgId: string, issueId: string, limit = 20): Promise<IssueWorkflowRun[]> {
    return this.sorted(
      [...this.rows.values()].filter((row) => row.orgId === orgId && row.issueId === issueId),
    )
      .slice(0, Math.max(0, Math.trunc(limit)))
      .map((row) => this.copy(row));
  }

  async listActive(orgId: string, issueId: string): Promise<IssueWorkflowRun[]> {
    return this.sorted(
      [...this.rows.values()].filter(
        (row) => row.orgId === orgId && row.issueId === issueId && row.status === 'running',
      ),
    ).map((row) => this.copy(row));
  }

  async listRunning(orgId: string): Promise<IssueWorkflowRun[]> {
    return [...this.rows.values()]
      .filter((row) => row.orgId === orgId && row.status === 'running')
      .sort(
        (left, right) =>
          left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
      )
      .map((row) => this.copy(row));
  }

  async listUnhandled(orgId: string, limit = 20): Promise<IssueWorkflowRun[]> {
    return [...this.rows.values()]
      .filter((row) => row.orgId === orgId && row.status !== 'running' && row.handledAt === null)
      .sort(
        (left, right) =>
          left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
      )
      .slice(0, Math.max(0, Math.trunc(limit)))
      .map((row) => this.copy(row));
  }

  async latestGate(
    orgId: string,
    issueId: string,
    since: string,
    statusKey?: string,
    step?: string,
  ): Promise<IssueWorkflowRun | undefined> {
    const row = [...this.rows.values()]
      .filter(
        (entry) =>
          entry.orgId === orgId &&
          entry.issueId === issueId &&
          entry.phase === 'gate' &&
          entry.createdAt >= since &&
          (statusKey === undefined || entry.requestedStatus === statusKey) &&
          (step === undefined || entry.step === step),
      )
      .sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id),
      )[0];
    return row === undefined ? undefined : this.copy(row);
  }

  private sorted(rows: IssueWorkflowRun[]): IssueWorkflowRun[] {
    return rows.sort(
      (left, right) =>
        right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id),
    );
  }

  private copy(row: IssueWorkflowRun): IssueWorkflowRun {
    return { ...row, verdicts: [...row.verdicts] };
  }

  reset(): void {
    this.rows.clear();
    this.seq = 0;
  }
}
