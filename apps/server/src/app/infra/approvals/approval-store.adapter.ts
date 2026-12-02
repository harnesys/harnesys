import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type { ApprovalKind, ApprovalOption, ApprovalStatus } from '@harnesys/contracts';
import { type Kysely, type Selectable, sql, type Transaction } from 'kysely';
import { ApprovalNotFoundException } from '../../domain/approval/approval.error.ts';
import {
  APPROVAL_LIST_DEFAULT_LIMIT,
  APPROVAL_LIST_MAX_LIMIT,
  type ApprovalContext,
  type ApprovalDecideInput,
  type ApprovalListFilter,
  type ApprovalRecord,
  type ApprovalRequestInput,
  type ApprovalResumeState,
} from '../../domain/approval/approval.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { ApprovalsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type ApprovalRow = Selectable<ApprovalsTable>;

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

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }

  async request(orgId: string, input: ApprovalRequestInput): Promise<{ id: string }> {
    return this.transactions.runInTransaction(orgId, async () => {
      const session = await this.provider.openOrg(orgId);
      const executor = this.writeExecutor(orgId, session);
      await lockRunRequests(executor, session, orgId, input.runId);
      const existing = await executor
        .selectFrom('approvals')
        .select('id')
        .where('org_id', '=', orgId)
        .where('run_id', '=', input.runId)
        .where('interrupt_id', '=', input.interruptId)
        .where('status', '<>', 'superseded')
        .executeTakeFirst();
      if (existing !== undefined) {
        return { id: existing.id };
      }
      await executor
        .updateTable('approvals')
        .set({ status: 'superseded' })
        .where('org_id', '=', orgId)
        .where('run_id', '=', input.runId)
        .where('status', '=', 'pending')
        .where('interrupt_id', '<>', input.interruptId)
        .execute();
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
          resume_state: 'pending',
          decision_seq: 0,
          created_at: new Date().toISOString(),
        })
        .execute();
      return { id };
    });
  }

  async decide(
    orgId: string,
    input: ApprovalDecideInput,
  ): Promise<{ winner: boolean; status: ApprovalStatus }> {
    return this.transactions.runInTransaction(orgId, async () => {
      const session = await this.provider.openOrg(orgId);
      const executor = this.writeExecutor(orgId, session);
      const row = await findRow(executor, orgId, input.approvalId);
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
        return { winner: false, status: await statusOf(executor, orgId, input.approvalId) };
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
    const rows = await query.orderBy('created_at', 'desc').limit(limit).execute();
    return rows.map(rowToRecord);
  }

  async get(orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await findRow(this.readExecutor(orgId, session), orgId, approvalId);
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
    const session = await this.provider.openOrg(orgId);
    const rows = await this.writeExecutor(orgId, session)
      .updateTable('approvals')
      .set({
        status: 'cancelled',
        decided_by: 'system',
        decided_at: new Date().toISOString(),
        decision_seq: sql<number>`decision_seq + 1`,
      })
      .where('org_id', '=', orgId)
      .where('run_id', '=', runId)
      .where('status', '=', 'pending')
      .returningAll()
      .execute();
    return rows.map(rowToRecord);
  }

  async listResumable(orgId: string, olderThan: string, limit: number): Promise<ApprovalRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('resume_state', '=', 'decided')
      .where('status', 'in', ['approved', 'denied'])
      .where('decided_at', '<=', olderThan)
      .orderBy('decided_at', 'asc')
      .limit(limit)
      .execute();
    return rows.map(rowToRecord);
  }

  async markResumeApplied(orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.writeExecutor(orgId, session)
      .updateTable('approvals')
      .set({ resume_state: 'applied' })
      .where('org_id', '=', orgId)
      .where('id', '=', approvalId)
      .where('resume_state', '=', 'decided')
      .returningAll()
      .executeTakeFirst();
    return row === undefined ? null : rowToRecord(row);
  }

  async markResumeCancelled(orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.writeExecutor(orgId, session)
      .updateTable('approvals')
      .set({
        status: 'cancelled',
        decided_by: 'system',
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
  }
}

async function lockRunRequests(
  executor: OrgExecutor,
  session: OrgSession,
  orgId: string,
  runId: string,
): Promise<void> {
  if (session.dialect !== 'postgres') {
    return;
  }
  await sql`SELECT pg_advisory_xact_lock(hashtext('harnesys_approval'), hashtext(${`${orgId}:${runId}`}))`.execute(
    executor,
  );
}

async function findRow(
  executor: OrgExecutor,
  orgId: string,
  approvalId: string,
): Promise<ApprovalRow | null> {
  const row = await executor
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', approvalId)
    .executeTakeFirst();
  return row ?? null;
}

async function statusOf(
  executor: OrgExecutor,
  orgId: string,
  approvalId: string,
): Promise<ApprovalStatus> {
  const fresh = await executor
    .selectFrom('approvals')
    .select('status')
    .where('org_id', '=', orgId)
    .where('id', '=', approvalId)
    .executeTakeFirst();
  if (fresh === undefined) {
    throw new ApprovalNotFoundException(approvalId);
  }
  return fresh.status as ApprovalStatus;
}

function contextForDecision(row: ApprovalRow, input: ApprovalDecideInput): ApprovalContext {
  const context = parseContext(row.context);
  if (input.note !== undefined) {
    context.note = input.note;
  }
  if (input.decision === 'approve' || input.decision === 'approve_once') {
    context.override = { ops: context.ops ?? [] };
  }
  if (input.resume !== undefined) {
    context.resume = input.resume;
  }
  return context;
}

function parseContext(raw: string): ApprovalContext {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ApprovalContext) : { source: '' };
  } catch {
    return { source: '' };
  }
}

function parseJsonArray(raw: string): unknown[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function rowToRecord(row: ApprovalRow): ApprovalRecord {
  return {
    id: row.id,
    runId: row.run_id,
    agentId: row.agent_id,
    threadId: row.thread_id,
    interruptId: row.interrupt_id,
    kind: row.kind as ApprovalKind,
    question: row.question,
    options: parseJsonArray(row.options) as ApprovalOption[],
    context: parseContext(row.context),
    status: row.status as ApprovalStatus,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
    decisionSeq: row.decision_seq,
    resumeState: (row.resume_state ?? 'pending') as ApprovalResumeState,
    createdAt: row.created_at,
  };
}
