import type { ApprovalPublic } from '@harnesys/contracts';
import { type ActorRecord, toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';

export function toApprovalPublic(
  row: ApprovalRecord,
  actorById: ReadonlyMap<string, ActorRecord> = new Map(),
): ApprovalPublic {
  const target = row.targetActorId === null ? null : (actorById.get(row.targetActorId) ?? null);
  const decidedByActor =
    row.decidedByActorId === null ? null : (actorById.get(row.decidedByActorId) ?? null);
  return {
    id: row.id,
    runId: row.runId,
    agentId: row.agentId,
    threadId: row.threadId,
    interruptId: row.interruptId,
    kind: row.kind,
    question: row.question,
    options: row.options,
    context: {
      source: row.context.source,
      ...(row.context.ops ? { ops: row.context.ops } : {}),
      ...(row.context.tool ? { tool: row.context.tool } : {}),
      ...(row.context.note ? { note: row.context.note } : {}),
      ...(row.context.override ? { override: row.context.override } : {}),
      ...(row.context.budget ? { budget: row.context.budget } : {}),
      ...(row.context.file ? { file: row.context.file } : {}),
      ...(row.context.change ? { change: row.context.change } : {}),
      ...(row.context.delegated ? { delegated: row.context.delegated } : {}),
    },
    status: row.status,
    target: target === null ? null : toActorRef(target),
    decidedBy: row.decidedBy,
    decidedByActor: decidedByActor === null ? null : toActorRef(decidedByActor),
    decidedAt: row.decidedAt,
    decisionSeq: row.decisionSeq,
    createdAt: row.createdAt,
    archivedAt: row.archivedAt,
  };
}

export function actorIdsOf(rows: readonly ApprovalRecord[]): string[] {
  const ids = new Set<string>();
  for (const row of rows) {
    if (row.targetActorId !== null) {
      ids.add(row.targetActorId);
    }
    if (row.decidedByActorId !== null) {
      ids.add(row.decidedByActorId);
    }
  }
  return [...ids];
}

export async function approvalActorMap(
  actors: ActorDirectoryPort,
  orgId: string,
  rows: readonly ApprovalRecord[],
): Promise<Map<string, ActorRecord>> {
  const ids = new Set(actorIdsOf(rows));
  if (ids.size === 0) {
    return new Map();
  }
  const all = await actors.listAll(orgId);
  return new Map(all.filter((actor) => ids.has(actor.id)).map((actor) => [actor.id, actor]));
}
