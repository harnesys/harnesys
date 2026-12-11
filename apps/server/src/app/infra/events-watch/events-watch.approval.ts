import type { EventsWatchApprovalFrame, EventsWatchApprovalRecord } from '@harnesys/studio-shared';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import type { ApprovalEvent } from '../../domain/approval/approval-events.port.ts';
import type { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';

export interface ApprovalFrameDeps {
  hub: EventsWatchHubPort;
  authority: ApprovalAuthorityPort;
}

export async function publishApprovalFrame(
  deps: ApprovalFrameDeps,
  orgId: string,
  event: ApprovalEvent,
): Promise<void> {
  const frame: EventsWatchApprovalFrame = {
    orgId,
    type: event.type,
    approval: toWatchApproval(event.approval),
  };
  const actorIds = await deps.authority.eligibleActorIds(orgId, event.approval);
  deps.hub.publish(orgId, 'approval', frame, { kind: 'actors', actorIds });
}

export function toWatchApproval(row: ApprovalRecord): EventsWatchApprovalRecord {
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
    targetActorId: row.targetActorId,
    decidedBy: row.decidedBy,
    decidedByActorId: row.decidedByActorId,
    decidedAt: row.decidedAt,
    decisionSeq: row.decisionSeq,
    createdAt: row.createdAt,
  };
}
