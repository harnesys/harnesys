import type { ApprovalKind, ApprovalOption } from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import type {
  ApprovalContext,
  ApprovalDecideInput,
  ApprovalRecord,
  ApprovalResumeState,
  ApprovalStatus,
} from '../../domain/approval/approval.ts';
import type { ApprovalsTable } from '../persistence/schema/org-db.ts';

export type ApprovalRow = Selectable<ApprovalsTable>;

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
