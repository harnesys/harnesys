import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { ApprovalRecord, ApprovalSurface } from '../../domain/approval/approval.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';

export interface ApprovalDecision {
  row: ApprovalRecord;
  actor: ActorRecord;
}

export interface ApprovalCloseDeps {
  store: ApprovalStorePort;
  events: ApprovalEventsPort;
}

export async function closeApprovalFromRespond(
  deps: ApprovalCloseDeps,
  orgId: string,
  decision: ApprovalDecision | null,
  payload: unknown,
  surface: ApprovalSurface,
): Promise<void> {
  if (decision === null) {
    return;
  }
  const resolved = resolveDecisionFromPayload(payload);
  if (resolved === null) {
    return;
  }
  const result = await deps.store.decide(orgId, {
    approvalId: decision.row.id,
    decision: resolved,
    surface,
    decidedByActorId: decision.actor.id,
  });
  if (result.winner) {
    const decided = (await deps.store.get(orgId, decision.row.id)) ?? decision.row;
    deps.events.emit(orgId, { type: 'decided', approval: decided });
  }
}

export async function closeApprovalFromReject(
  deps: ApprovalCloseDeps,
  orgId: string,
  decision: ApprovalDecision | null,
  surface: ApprovalSurface,
): Promise<void> {
  if (decision === null) {
    return;
  }
  const result = await deps.store.decide(orgId, {
    approvalId: decision.row.id,
    decision: 'deny',
    surface,
    decidedByActorId: decision.actor.id,
  });
  if (result.winner) {
    const decided = (await deps.store.get(orgId, decision.row.id)) ?? decision.row;
    deps.events.emit(orgId, { type: 'decided', approval: decided });
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function resolveDecisionFromPayload(
  payload: unknown,
): 'approve' | 'approve_once' | 'deny' | 'block_path' | null {
  if (!isRecord(payload)) {
    return null;
  }
  if (payload.approved === true) {
    const hasRule = isRecord(payload.rule) && typeof payload.rule.kind === 'string';
    return hasRule ? 'approve' : 'approve_once';
  }
  if (payload.approved === false) {
    return payload.blockPath === true ? 'block_path' : 'deny';
  }
  return null;
}
