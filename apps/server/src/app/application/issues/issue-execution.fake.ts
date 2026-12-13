import type { ReserveIssueExecutionInput } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution, IssueExecutionState } from '../../domain/issue/issue-execution.ts';

export class MemoryIssueExecutions extends IssueExecutionPort {
  readonly rows = new Map<string, IssueExecution>();
  private readonly dispatchedIds = new Set<string>();

  single(): IssueExecution | null {
    for (const [id, row] of this.rows) {
      if (this.dispatchedIds.has(id)) {
        return { ...row };
      }
    }
    return null;
  }

  findById(): never {
    throw new Error('not used');
  }

  async findActiveByIssue(orgId: string, issueId: string): Promise<IssueExecution | null> {
    for (const row of this.rows.values()) {
      if (row.orgId === orgId && row.issueId === issueId && row.state !== 'released') {
        return { ...row };
      }
    }
    return null;
  }

  findByCorrelationId(): never {
    throw new Error('not used');
  }

  async findByRunId(orgId: string, runId: string): Promise<IssueExecution | null> {
    for (const row of this.rows.values()) {
      if (row.orgId === orgId && row.runId === runId) {
        return { ...row };
      }
    }
    return null;
  }

  async findLatestByIssue(orgId: string, issueId: string): Promise<IssueExecution | null> {
    let latest: IssueExecution | null = null;
    for (const row of this.rows.values()) {
      if (row.orgId === orgId && row.issueId === issueId) {
        latest = { ...row };
      }
    }
    return latest;
  }

  listActive(): never {
    throw new Error('not used');
  }

  async reserve(input: ReserveIssueExecutionInput): Promise<IssueExecution> {
    const row: IssueExecution = {
      id: input.id,
      orgId: input.orgId,
      issueId: input.issueId,
      runId: null,
      agentId: input.agentId,
      worktreeId: input.worktreeId ?? null,
      correlationId: input.correlationId,
      leaseEpoch: 0,
      state: 'reserved',
      requestedStatus: input.requestedStatus,
      ruleId: input.ruleId ?? null,
      profileId: input.profileId ?? null,
      createdAt: input.createdAt,
      updatedAt: input.updatedAt,
    };
    this.rows.set(row.id, row);
    this.dispatchedIds.add(row.id);
    return { ...row };
  }

  async setWorktree(
    orgId: string,
    id: string,
    worktreeId: string,
    updatedAt: string,
  ): Promise<IssueExecution | null> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== orgId) {
      return null;
    }
    row.worktreeId = worktreeId;
    row.updatedAt = updatedAt;
    return { ...row };
  }

  async activate(
    orgId: string,
    id: string,
    runId: string,
    updatedAt: string,
  ): Promise<IssueExecution | null> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== orgId) {
      return null;
    }
    row.runId = runId;
    row.state = 'active';
    row.updatedAt = updatedAt;
    return { ...row };
  }

  async setState(
    orgId: string,
    id: string,
    state: IssueExecutionState,
    updatedAt: string,
  ): Promise<IssueExecution | null> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== orgId) {
      return null;
    }
    row.state = state;
    row.updatedAt = updatedAt;
    return { ...row };
  }

  async setVerdict(
    orgId: string,
    id: string,
    verdict: string,
    updatedAt: string,
  ): Promise<IssueExecution | null> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== orgId || row.state === 'released' || row.outcome != null) {
      return null;
    }
    row.verdict = verdict;
    row.updatedAt = updatedAt;
    return { ...row };
  }

  async release(orgId: string, id: string, updatedAt: string): Promise<IssueExecution | null> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== orgId) {
      return null;
    }
    row.state = 'released';
    row.updatedAt = updatedAt;
    return { ...row };
  }

  releaseByRunId(): never {
    throw new Error('not used');
  }
}
