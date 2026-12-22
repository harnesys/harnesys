import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type { ApprovalStatus } from '@harnesys/contracts';
import { type Kysely, sql, type Transaction } from 'kysely';
import { ApprovalNotFoundException } from '../../domain/approval/approval.error.ts';
import {
  APPROVAL_LIST_DEFAULT_LIMIT,
  APPROVAL_LIST_MAX_LIMIT,
  type ApprovalDecideInput,
  type ApprovalListFilter,
  type ApprovalRecord,
  type ApprovalRequestInput,
  type ApprovalResumeCursor,
  isRunScopedApprovalKind,
  RUN_SCOPED_APPROVAL_KINDS,
} from '../../domain/approval/approval.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { advisoryLock } from '../persistence/org-sql.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import {
  approvalStatusOf,
  contextForDecision,
  findApprovalRow,
  rowToRecord,
} from './approval-row.ts';
import { setApprovalArchived } from './approval-store.archive.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class ApprovalStoreAdapter extends ApprovalStorePort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writeExecutor(orgId: string): OrgExecutor {
    return writeExecutorFor(orgId);
  }

  async request(
    orgId: string,
    input: ApprovalRequestInput,
  ): Promise<{ id: string; created: boolean }> {
    return this.transactions.runInTransaction(orgId, async () => {
      const session = await this.provider.openOrg(orgId);
      const executor = this.writeExecutor(orgId);
      await lockRunRequests(executor, session, orgId, input.runId);
      const existing = await executor
        .selectFrom('approvals')
        .select(['id', 'status'])
        .where('org_id', '=', orgId)
        .where('run_id', '=', input.runId)
        .where('interrupt_id', '=', input.interruptId)
        .where('status', '<>', 'superseded')
        .executeTakeFirst();
      if (existing !== undefined && existing.status !== 'cancelled') {
        return { id: existing.id, created: false };
      }
      if (existing !== undefined) {
        await executor
          .updateTable('approvals')
          .set({ status: 'superseded' })
          .where('org_id', '=', orgId)
          .where('id', '=', existing.id)
          .execute();
      }
      if (isRunScopedApprovalKind(input.kind)) {
        await executor
          .updateTable('approvals')
          .set({ status: 'superseded' })
          .where('org_id', '=', orgId)
          .where('run_id', '=', input.runId)
          .where('status', '=', 'pending')
          .where('interrupt_id', '<>', input.interruptId)
          .where('kind', 'in', [...RUN_SCOPED_APPROVAL_KINDS])
          .execute();
      }
      const id = randomUUID();
      await executor
        .insertInto('approvals')
        .values({
          id,
          org_id: orgId,
          run_id: input.runId,
          agent_id: input.agentId,
          thread_id: input.threadId,
          interrupt_id: input.interruptId,
          kind: input.kind,
          question: input.question,
          options: JSON.stringify(input.options),
          context: JSON.stringify(input.context),
          status: 'pending',
          target_actor_id: input.targetActorId,
          resume_state: 'pending',
          decision_seq: 0,
          created_at: new Date().toISOString(),
          archived_at: null,
        })
        .execute();
      return { id, created: true };
    });
  }

  async decide(
    orgId: string,
    input: ApprovalDecideInput,
  ): Promise<{ winner: boolean; status: ApprovalStatus }> {
    return this.transactions.runInTransaction(orgId, async () => {
      await this.provider.openOrg(orgId);
      const executor = this.writeExecutor(orgId);
      const row = await findApprovalRow(executor, orgId, input.approvalId);
      if (row === null) {
        throw new ApprovalNotFoundException(input.approvalId);
      }
      if (row.status !== 'pending') {
        return { winner: false, status: row.status as ApprovalStatus };
      }
      const status: ApprovalStatus =
        input.decision === 'deny' || input.decision === 'block_path' ? 'denied' : 'approved';
      const updated = await executor
        .updateTable('approvals')
        .set({
          status,
          decided_by: input.surface,
          decided_by_actor_id: input.decidedByActorId,
          decided_at: new Date().toISOString(),
          decision_seq: sql<number>`decision_seq + 1`,
          resume_state: 'decided',
          context: JSON.stringify(contextForDecision(row, input)),
        })
        .where('org_id', '=', orgId)
        .where('id', '=', input.approvalId)
        .where('status', '=', 'pending')
        .returning('id')
        .executeTakeFirst();
      if (updated === undefined) {
        return { winner: false, status: await approvalStatusOf(executor, orgId, input.approvalId) };
      }
      return { winner: true, status };
    });
  }

  async list(orgId: string, filter: ApprovalListFilter = {}): Promise<ApprovalRecord[]> {
    const limit = Math.min(filter.limit ?? APPROVAL_LIST_DEFAULT_LIMIT, APPROVAL_LIST_MAX_LIMIT);
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    let query = executor.selectFrom('approvals').selectAll().where('org_id', '=', orgId);
    if (filter.status !== undefined) {
      query = query.where('status', '=', filter.status);
    }
    if (filter.statuses !== undefined && filter.statuses.length > 0) {
      query = query.where('status', 'in', filter.statuses);
    }
    if (filter.archived === true) {
      query = query.where('archived_at', 'is not', null);
    } else if (filter.archived === false || filter.includeArchived !== true) {
      query = query.where('archived_at', 'is', null);
    }
    if (filter.createdBefore !== undefined) {
      query = query.where('created_at', '<=', filter.createdBefore);
    }
    if (filter.before !== undefined) {
      const before = filter.before;
      query = query.where((eb) =>
        eb.or([
          eb('created_at', '<', before.createdAt),
          eb.and([eb('created_at', '=', before.createdAt), eb('id', '<', before.id)]),
        ]),
      );
    }
    const rows = await query
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    return rows.map(rowToRecord);
  }

  async get(orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await findApprovalRow(this.readExecutor(orgId, session), orgId, approvalId);
    return row === null ? null : rowToRecord(row);
  }

  async getByRunInterrupt(
    orgId: string,
    runId: string,
    interruptId: string,
  ): Promise<ApprovalRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('run_id', '=', runId)
      .where('interrupt_id', '=', interruptId)
      .where('status', '=', 'pending')
      .executeTakeFirst();
    return row === undefined ? null : rowToRecord(row);
  }

  async markRunCancelled(orgId: string, runId: string): Promise<ApprovalRecord[]> {
    return this.transactions.runInTransaction(orgId, async () => {
      await this.provider.openOrg(orgId);
      const rows = await this.writeExecutor(orgId)
        .updateTable('approvals')
        .set({
          status: 'cancelled',
          decided_by: 'system',
          decided_by_actor_id: null,
          decided_at: new Date().toISOString(),
          decision_seq: sql<number>`decision_seq + 1`,
        })
        .where('org_id', '=', orgId)
        .where('run_id', '=', runId)
        .where('status', '=', 'pending')
        .where('kind', 'in', [...RUN_SCOPED_APPROVAL_KINDS])
        .returningAll()
        .execute();
      return rows.map(rowToRecord);
    });
  }

  override async cancel(orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    return this.transactions.runInTransaction(orgId, async () => {
      await this.provider.openOrg(orgId);
      const row = await this.writeExecutor(orgId)
        .updateTable('approvals')
        .set({
          status: 'cancelled',
          decided_by: 'system',
          decided_by_actor_id: null,
          decided_at: new Date().toISOString(),
          decision_seq: sql<number>`decision_seq + 1`,
          resume_state: 'applied',
        })
        .where('org_id', '=', orgId)
        .where('id', '=', approvalId)
        .where('status', '=', 'pending')
        .returningAll()
        .executeTakeFirst();
      return row === undefined ? null : rowToRecord(row);
    });
  }

  async listResumable(
    orgId: string,
    olderThan: string,
    limit: number,
    after?: ApprovalResumeCursor,
  ): Promise<ApprovalRecord[]> {
    const session = await this.provider.openOrg(orgId);
    let query = this.readExecutor(orgId, session)
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('resume_state', '=', 'decided')
      .where('status', 'in', ['approved', 'denied'])
      .where('kind', 'in', [...RUN_SCOPED_APPROVAL_KINDS])
      .where('decided_at', '<=', olderThan);
    if (after !== undefined) {
      query = query.where((eb) =>
        eb.or([
          eb('decided_at', '>', after.decidedAt),
          eb.and([eb('decided_at', '=', after.decidedAt), eb('id', '>', after.id)]),
        ]),
      );
    }
    const rows = await query
      .orderBy('decided_at', 'asc')
      .orderBy('id', 'asc')
      .limit(limit)
      .execute();
    return rows.map(rowToRecord);
  }

  async markResumeApplied(orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    return this.transactions.runInTransaction(orgId, async () => {
      await this.provider.openOrg(orgId);
      const row = await this.writeExecutor(orgId)
        .updateTable('approvals')
        .set({ resume_state: 'applied' })
        .where('org_id', '=', orgId)
        .where('id', '=', approvalId)
        .where('resume_state', '=', 'decided')
        .returningAll()
        .executeTakeFirst();
      return row === undefined ? null : rowToRecord(row);
    });
  }

  async markResumeCancelled(orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    return this.transactions.runInTransaction(orgId, async () => {
      await this.provider.openOrg(orgId);
      const row = await this.writeExecutor(orgId)
        .updateTable('approvals')
        .set({
          status: 'cancelled',
          decided_by: 'system',
          decided_by_actor_id: null,
          decided_at: new Date().toISOString(),
          decision_seq: sql<number>`decision_seq + 1`,
          resume_state: 'applied',
        })
        .where('org_id', '=', orgId)
        .where('id', '=', approvalId)
        .where('resume_state', '=', 'decided')
        .returningAll()
        .executeTakeFirst();
      return row === undefined ? null : rowToRecord(row);
    });
  }

  async setArchived(
    orgId: string,
    approvalId: string,
    archived: boolean,
  ): Promise<ApprovalRecord | null> {
    return this.transactions.runInTransaction(orgId, async () => {
      await this.provider.openOrg(orgId);
      return await setApprovalArchived(this.writeExecutor(orgId), orgId, approvalId, archived);
    });
  }
}

async function lockRunRequests(
  executor: OrgExecutor,
  session: OrgSession,
  orgId: string,
  runId: string,
): Promise<void> {
  await advisoryLock(executor, session, 'harnesys_approval', `${orgId}:${runId}`);
}
