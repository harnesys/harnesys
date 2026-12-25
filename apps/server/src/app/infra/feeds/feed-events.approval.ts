import type { FeedBlock, FeedSeverity } from '@harnesys/contracts';
import type { PublishFeedEntryUseCase } from '../../application/feeds/publish-feed-entry.use-case.ts';
import type { ApprovalRecord, ApprovalStatus } from '../../domain/approval/approval.ts';
import type { ApprovalEvent } from '../../domain/approval/approval-events.port.ts';
import { clip, type FieldEntry } from './feed-events.helpers.ts';

type ApprovalEventKind = 'requested' | 'decided' | 'cancelled';

const APPROVAL_EVENT_TYPES: Record<ApprovalEventKind, string> = {
  requested: 'approval.requested',
  decided: 'approval.decided',
  cancelled: 'approval.cancelled',
};

export class ApprovalFeedEventsPublisher {
  constructor(private readonly publisher: PublishFeedEntryUseCase) {}

  async handle(orgId: string, event: ApprovalEvent): Promise<void> {
    const approval = event.approval;
    const isRequest = event.type === 'requested';
    const actor = approvalActor(approval, event.type);
    await this.publisher.execute({
      orgId,
      actorId: actor.actorId,
      actorKind: actor.actorKind,
      actorLabel: actor.actorLabel,
      eventType: APPROVAL_EVENT_TYPES[event.type],
      title: approvalTitle(approval, event.type),
      body: approvalBody(approval, event.type),
      blocks: approvalBlocks(approval, event.type),
      severity: approvalSeverity(approval, event.type),
      tags: [approval.kind, approval.status, approval.context.source],
      facets: {
        agentId: approval.agentId,
        actorId: isRequest ? null : (approval.decidedByActorId ?? null),
      },
      refs: {
        approvalId: approval.id,
        threadId: approval.threadId,
      },
      occurredAt: isRequest ? approval.createdAt : (approval.decidedAt ?? approval.createdAt),
      dedupeKey: `approval:${approval.id}:${event.type}:${approval.decisionSeq}:${approval.status}`,
    });
  }
}

function approvalTitle(approval: ApprovalRecord, type: ApprovalEventKind): string {
  const subject = clip(approval.question.trim() || approval.kind, 120);
  if (type === 'requested') {
    return `Approval requested: ${subject}`;
  }
  if (type === 'decided') {
    return `Approval ${approval.status}: ${subject}`;
  }
  return `Approval cancelled: ${subject}`;
}

function approvalBody(approval: ApprovalRecord, type: ApprovalEventKind): string {
  const lines: string[] = [];
  if (type === 'requested') {
    if (approval.question.trim().length > 0) {
      lines.push(approval.question.trim());
    }
    if (approval.context.note !== undefined && approval.context.note.trim().length > 0) {
      lines.push(approval.context.note.trim());
    }
    return lines.join('\n\n');
  }
  if (type === 'decided') {
    const decision = approval.decidedBy
      ? `Decision: ${approval.status} by ${approval.decidedBy}`
      : `Decision: ${approval.status}`;
    lines.push(decision);
    if (approval.context.note !== undefined && approval.context.note.trim().length > 0) {
      lines.push(approval.context.note.trim());
    }
    return lines.join('\n\n');
  }
  return approval.context.note?.trim() ?? 'The approval was cancelled before a decision.';
}

function approvalBlocks(approval: ApprovalRecord, type: ApprovalEventKind): FeedBlock[] {
  const fields: FieldEntry[] = [
    { label: 'Approval', value: clip(approval.id) },
    { label: 'Kind', value: clip(approval.kind) },
    { label: 'Agent', value: clip(approval.agentId) },
    { label: 'Source', value: clip(approval.context.source) },
    { label: 'Status', value: clip(approval.status) },
  ];
  if (approval.context.tool?.name !== undefined) {
    fields.push({ label: 'Tool', value: clip(approval.context.tool.name) });
  }
  if (approval.context.file !== undefined) {
    fields.push({
      label: 'File',
      value: clip(approval.context.file.requestedPath || approval.context.file.canonicalPath),
    });
  }
  if (type !== 'requested' && approval.decidedBy !== null) {
    fields.push({ label: 'Decided by', value: clip(approval.decidedBy) });
  }
  if (approval.targetActorId !== null) {
    fields.push({ label: 'Target', value: clip(approval.targetActorId) });
  }
  return [{ type: 'fields', fields }];
}

function approvalSeverity(approval: ApprovalRecord, type: ApprovalEventKind): FeedSeverity {
  if (type === 'requested') {
    return 'warning';
  }
  if (type === 'cancelled') {
    return 'warning';
  }
  return decisionSeverity(approval.status);
}

function decisionSeverity(status: ApprovalStatus): FeedSeverity {
  switch (status) {
    case 'approved':
      return 'success';
    case 'denied':
      return 'error';
    case 'cancelled':
    case 'superseded':
      return 'warning';
    case 'pending':
      return 'info';
  }
}

function approvalActor(
  approval: ApprovalRecord,
  type: ApprovalEventKind,
): {
  actorId: string | null;
  actorKind: 'user' | 'agent' | 'system';
  actorLabel: string;
} {
  if (type === 'requested') {
    return {
      actorId: null,
      actorKind: 'agent',
      actorLabel: approval.agentId,
    };
  }
  if (type === 'decided' && approval.decidedByActorId !== null) {
    return {
      actorId: approval.decidedByActorId,
      actorKind: 'user',
      actorLabel: approval.decidedBy ?? approval.decidedByActorId,
    };
  }
  return {
    actorId: approval.decidedByActorId,
    actorKind: 'system',
    actorLabel: approval.decidedBy ?? 'System',
  };
}
