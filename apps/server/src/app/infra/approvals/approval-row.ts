import type { ApprovalKind, ApprovalOption } from '@harnesys/contracts';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { ApprovalNotFoundException } from '../../domain/approval/approval.error.ts';
import type {
  ApprovalContext,
  ApprovalDecideInput,
  ApprovalRecord,
  ApprovalResumeCursor,
  ApprovalResumeState,
  ApprovalStatus,
} from '../../domain/approval/approval.ts';
import { RUN_SCOPED_APPROVAL_KINDS } from '../../domain/approval/approval.ts';
import type { ApprovalsTable, OrgDB } from '../persistence/schema/org-db.ts';

export type ApprovalRow = Selectable<ApprovalsTable>;

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function findApprovalRow(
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

export async function findPendingApprovalForInterrupt(
  executor: OrgExecutor,
  orgId: string,
  runId: string,
  interruptId: string,
): Promise<ApprovalRow | null> {
  const row = await executor
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .where('interrupt_id', '=', interruptId)
    .where('status', '=', 'pending')
    .executeTakeFirst();
  return row ?? null;
}

export async function findLatestApprovalForInterrupt(
  executor: OrgExecutor,
  orgId: string,
  runId: string,
  interruptId: string,
): Promise<ApprovalRow | null> {
  const row = await executor
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .where('interrupt_id', '=', interruptId)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .executeTakeFirst();
  return row ?? null;
}

export async function listResumableApprovalRows(
  executor: OrgExecutor,
  orgId: string,
  olderThan: string,
  limit: number,
  after?: ApprovalResumeCursor,
): Promise<ApprovalRow[]> {
  let query = executor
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
  return query.orderBy('decided_at', 'asc').orderBy('id', 'asc').limit(limit).execute();
}

export async function approvalStatusOf(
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

export function contextForDecision(row: ApprovalRow, input: ApprovalDecideInput): ApprovalContext {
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

export function rowToRecord(row: ApprovalRow): ApprovalRecord {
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
    targetActorId: row.target_actor_id,
    decidedBy: row.decided_by,
    decidedByActorId: row.decided_by_actor_id,
    decidedAt: row.decided_at,
    decisionSeq: row.decision_seq,
    resumeState: (row.resume_state ?? 'pending') as ApprovalResumeState,
    createdAt: row.created_at,
    archivedAt: row.archived_at ?? null,
  };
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
