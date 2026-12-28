import { Injectable } from '@harnesys/brix';
import type { Kysely, Transaction } from 'kysely';
import type { IssueRunOutcomeKind } from '../../domain/issue/issue-events.port.ts';
import type { IssueExecution, IssueExecutionState } from '../../domain/issue/issue-execution.ts';
import {
  type IssueAttemptsSnapshot,
  type IssueBoardStatusAttemptsRow,
  IssueExecutionJournalPort,
  type SettleIssueExecutionInput,
} from '../../domain/issue/issue-execution-journal.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IssueExecutionsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { chunkSqlValues } from '../persistence/sql-in-chunks.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type ExecutionRow = IssueExecutionsTable;

const TERMINAL_WORKFLOW_RUN_STATUSES = ['completed', 'failed', 'cancelled', 'timeout'] as const;

interface AttemptGroupRow {
  requested_status: string;
  agent_id: string | null;
  rule_id: string | null;
  count: number | string;
}

interface WorkflowAttemptGroupRow {
  requested_status: string;
  rule_id: string | null;
  count: number | string;
}

@Injectable()
export class IssueExecutionJournalAdapter extends IssueExecutionJournalPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async settleByRunId(
    orgId: string,
    runId: string,
    input: SettleIssueExecutionInput,
  ): Promise<IssueExecution | null> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('issue_executions')
          .set({
            outcome: input.outcome,
            stop_reason: input.stopReason,
            settled_at: input.settledAt,
            updated_at: input.settledAt,
          })
          .where('org_id', '=', orgId)
          .where('run_id', '=', runId)
          .where('outcome', 'is', null)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? null : mapRow(row);
      },
      'issue execution journal settle',
    );
  }

  async listByIssue(orgId: string, issueId: string): Promise<IssueExecution[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_executions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .execute();
    return rows.map(mapRow);
  }

  async listByIssues(orgId: string, issueIds: readonly string[]): Promise<IssueExecution[]> {
    if (issueIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const rows: ExecutionRow[] = [];
    for (const batch of chunkSqlValues([...new Set(issueIds)])) {
      rows.push(
        ...(await executor
          .selectFrom('issue_executions')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('issue_id', 'in', batch)
          .orderBy('created_at', 'desc')
          .orderBy('id', 'desc')
          .execute()),
      );
    }
    rows.sort(
      (left, right) =>
        right.created_at.localeCompare(left.created_at) || right.id.localeCompare(left.id),
    );
    return rows.map(mapRow);
  }

  async findLatestSettled(orgId: string, issueId: string): Promise<IssueExecution | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('issue_executions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .where('outcome', 'is not', null)
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row === undefined ? null : mapRow(row);
  }

  async getAttemptsSnapshot(
    orgId: string,
    issueId: string,
    statusKey: string,
    assigneeAgentId: string | null,
  ): Promise<IssueAttemptsSnapshot> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const executionRows = await executor
      .selectFrom('issue_executions')
      .select([
        'requested_status',
        'agent_id',
        'rule_id',
        (eb) => eb.fn.countAll<number | string>().as('count'),
      ])
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .where('outcome', 'is not', null)
      .where('run_id', 'is not', null)
      .groupBy(['requested_status', 'agent_id', 'rule_id'])
      .execute();
    const workflowRows: WorkflowAttemptGroupRow[] = await executor
      .selectFrom('issue_workflow_runs')
      .select([
        'requested_status',
        'rule_id',
        (eb) => eb.fn.countAll<number | string>().as('count'),
      ])
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .where('rule_id', 'is not', null)
      .where('status', 'in', [...TERMINAL_WORKFLOW_RUN_STATUSES])
      .where('outcome', 'is not', null)
      .groupBy(['requested_status', 'rule_id'])
      .execute();
    const rows: AttemptGroupRow[] = [
      ...executionRows,
      ...workflowRows.map((row) => ({ ...row, agent_id: null })),
    ];
    return attemptsSnapshotOf(rows, statusKey, assigneeAgentId);
  }

  async listBoardStatusAttempts(orgId: string): Promise<IssueBoardStatusAttemptsRow[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const executionRows = await executor
      .selectFrom('issue_executions as e')
      .innerJoin('issues as i', 'i.id', 'e.issue_id')
      .select([
        'i.board_id as boardId',
        'i.status_key as statusKey',
        (eb) => eb.fn.countAll<number | string>().as('attempts'),
      ])
      .where('e.org_id', '=', orgId)
      .whereRef('e.requested_status', '=', 'i.status_key')
      .where('e.outcome', 'is not', null)
      .where('e.run_id', 'is not', null)
      .where('i.archived_at', 'is', null)
      .groupBy(['i.board_id', 'i.status_key'])
      .execute();
    const workflowRows = await executor
      .selectFrom('issue_workflow_runs as w')
      .innerJoin('issues as i', 'i.id', 'w.issue_id')
      .select([
        'i.board_id as boardId',
        'i.status_key as statusKey',
        (eb) => eb.fn.countAll<number | string>().as('attempts'),
      ])
      .where('w.org_id', '=', orgId)
      .whereRef('w.requested_status', '=', 'i.status_key')
      .where('w.rule_id', 'is not', null)
      .where('w.status', 'in', [...TERMINAL_WORKFLOW_RUN_STATUSES])
      .where('w.outcome', 'is not', null)
      .where('i.archived_at', 'is', null)
      .groupBy(['i.board_id', 'i.status_key'])
      .execute();
    const totals = new Map<string, IssueBoardStatusAttemptsRow>();
    for (const row of [...executionRows, ...workflowRows]) {
      const key = `${row.boardId}:${row.statusKey}`;
      const existing = totals.get(key);
      const attempts = Number(row.attempts);
      if (existing === undefined) {
        totals.set(key, { boardId: row.boardId, statusKey: row.statusKey, attempts });
      } else {
        existing.attempts += attempts;
      }
    }
    return [...totals.values()].sort(
      (left, right) =>
        left.boardId.localeCompare(right.boardId) || left.statusKey.localeCompare(right.statusKey),
    );
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function attemptsSnapshotOf(
  rows: AttemptGroupRow[],
  statusKey: string,
  assigneeAgentId: string | null,
): IssueAttemptsSnapshot {
  let status = 0;
  let assignee = 0;
  const byRule: Record<string, number> = {};
  for (const row of rows) {
    const count = Number(row.count);
    if (row.requested_status === statusKey) {
      status += count;
      if (assigneeAgentId !== null && row.agent_id !== null && row.agent_id === assigneeAgentId) {
        assignee += count;
      }
    }
    if (row.rule_id !== null) {
      byRule[row.rule_id] = (byRule[row.rule_id] ?? 0) + count;
    }
  }
  return { status, assignee, byRule };
}

function mapRow(row: ExecutionRow): IssueExecution {
  return {
    id: row.id,
    orgId: row.org_id,
    issueId: row.issue_id,
    runId: row.run_id,
    agentId: row.agent_id,
    worktreeId: row.worktree_id,
    correlationId: row.correlation_id,
    leaseEpoch: row.lease_epoch,
    state: row.state as IssueExecutionState,
    requestedStatus: row.requested_status,
    ruleId: row.rule_id,
    profileId: row.profile_id,
    verdict: row.verdict,
    outcome: row.outcome as IssueRunOutcomeKind | null,
    stopReason: row.stop_reason,
    settledAt: row.settled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
