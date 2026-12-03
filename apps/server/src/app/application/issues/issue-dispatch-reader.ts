import { Injectable } from '@harnesys/brix';
import type { IssueDispatchState } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import {
  calculateIssueDispatchState,
  type IssueDispatchFacts,
  type RunStatusFact,
} from '../../domain/issue/issue-dispatch-state.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';

@Injectable()
export class IssueDispatchReader {
  constructor(
    private readonly executions: IssueExecutionPort,
    private readonly executor: LocalExecutorPort,
  ) {}

  async stateFor(
    orgId: string,
    issue: IssueRecord,
    board: IssueBoardRecord,
  ): Promise<IssueDispatchState> {
    const states = await this.statesFor(orgId, [issue], new Map([[board.id, board]]));
    return states.get(issue.id) ?? { kind: 'none' };
  }

  async statesFor(
    orgId: string,
    issues: readonly IssueRecord[],
    boards: ReadonlyMap<string, IssueBoardRecord>,
  ): Promise<Map<string, IssueDispatchState>> {
    if (issues.length === 0) {
      return new Map();
    }
    const active = await this.executions.listActive(orgId);
    const activeByIssue = new Map(active.map((row) => [row.issueId, row]));
    const runStatuses = await this.runStatuses(orgId, active);
    const now = new Date().toISOString();
    const states = new Map<string, IssueDispatchState>();
    for (const issue of issues) {
      const facts = this.factsFor(
        issue,
        boards.get(issue.boardId),
        activeByIssue.get(issue.id) ?? null,
        runStatuses,
        now,
      );
      states.set(issue.id, calculateIssueDispatchState(facts));
    }
    return states;
  }

  private async runStatuses(
    orgId: string,
    active: readonly IssueExecution[],
  ): Promise<Map<string, RunStatusFact>> {
    const statuses = new Map<string, RunStatusFact>();
    if (active.length === 0) {
      return statuses;
    }
    const lifecycle = await this.executor.lifecycle(orgId);
    for (const execution of active) {
      if (execution.runId === null || statuses.has(execution.runId)) {
        continue;
      }
      const run = await lifecycle.get(execution.runId);
      if (run !== null) {
        statuses.set(execution.runId, run.status);
      }
    }
    return statuses;
  }

  private factsFor(
    issue: IssueRecord,
    board: IssueBoardRecord | undefined,
    execution: IssueExecution | null,
    runStatuses: ReadonlyMap<string, RunStatusFact>,
    now: string,
  ): IssueDispatchFacts {
    return {
      assignee:
        issue.assignee === null
          ? null
          : {
              actorId: issue.assignee.id,
              kind: issue.assignee.kind,
              status: issue.assignee.status,
              agentId: issue.assigneeAgentId,
            },
      started:
        board?.statuses.find((status) => status.key === issue.statusKey)?.category === 'started',
      activeExecution:
        execution === null ? null : { state: execution.state, runId: execution.runId },
      runStatus: execution?.runId ? (runStatuses.get(execution.runId) ?? null) : null,
      blockedReason: issue.blockedReason,
      retryAt: issue.retryAt,
      lastOutcome: issue.fireTrail.at(-1)?.outcome ?? null,
      now,
    };
  }
}
