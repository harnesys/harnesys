import type { InboxItem, InboxItemKind, InboxListQuery } from '@harnesys/contracts';
import type { PromotionPendingSummary } from '../../domain/agent/agent-memory.port.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type {
  NotificationCursor,
  NotificationKind,
  NotificationRecord,
} from '../../domain/notifications/notification.ts';

export const APPROVAL_ID_PREFIX = 'approval:';
export const MEMORY_PROMOTION_ID_PREFIX = 'memory_promotion:';
export const SKILL_PROPOSAL_ID_PREFIX = 'skill_update:';

export function toInboxItem(record: NotificationRecord): InboxItem {
  return {
    id: `notification:${record.id}`,
    kind: record.kind,
    title: record.title,
    text: record.text,
    fields: record.fields,
    sourceKind: record.sourceKind,
    sourceId: record.sourceId,
    actorId: record.recipientActorId,
    readAt: record.readAt,
    deliveredAt: record.deliveredAt,
    createdAt: record.createdAt,
    archivedAt: record.archivedAt,
    readOnly: record.recipientActorId === null,
  };
}

export function toApprovalInboxItem(row: ApprovalRecord): InboxItem {
  return {
    id: `${APPROVAL_ID_PREFIX}${row.id}`,
    kind: 'approval',
    title: row.question,
    text: `Approval for run ${row.runId} in ${row.context.source}.`,
    fields: [],
    sourceKind: 'approval',
    sourceId: row.id,
    actorId: row.targetActorId,
    readAt: null,
    deliveredAt: null,
    createdAt: row.createdAt,
    archivedAt: row.archivedAt,
    readOnly: false,
  };
}

export function notificationKindOf(
  kind: InboxItemKind | undefined,
): NotificationKind | null | undefined {
  if (kind === undefined) {
    return undefined;
  }
  if (kind === 'approval' || kind === 'memory_promotion' || kind === 'skill_update') {
    return null;
  }
  return kind;
}

export function promotionItemsIncluded(query: InboxListQuery, archived: boolean): boolean {
  if (archived || query.status === 'history') {
    return false;
  }
  return query.kind === undefined || query.kind === 'memory_promotion';
}

export function skillProposalItemsIncluded(query: InboxListQuery, archived: boolean): boolean {
  if (archived || query.status === 'history') {
    return false;
  }
  return query.kind === undefined || query.kind === 'skill_update';
}

export function filterAfterCursor(
  items: InboxItem[],
  cursor: NotificationCursor | undefined,
): InboxItem[] {
  if (cursor === undefined) {
    return items;
  }
  return items.filter(
    (item) =>
      item.createdAt < cursor.createdAt ||
      (item.createdAt === cursor.createdAt && stripItemPrefix(item.id) < cursor.id),
  );
}

export function toPromotionInboxItem(
  agentId: string,
  agentName: string,
  summary: PromotionPendingSummary,
): InboxItem {
  const notes = summary.count === 1 ? 'note' : 'notes';
  return {
    id: `${MEMORY_PROMOTION_ID_PREFIX}${agentId}`,
    kind: 'memory_promotion',
    title: `${agentName} has ${summary.count} memory ${notes} to promote`,
    text: `Choose which notes to add to ${agentName}'s agent memory.`,
    fields: [
      { label: 'Agent', value: agentName },
      { label: 'Pending notes', value: String(summary.count) },
    ],
    sourceKind: 'agent',
    sourceId: agentId,
    actorId: null,
    readAt: null,
    deliveredAt: null,
    createdAt: summary.latestCreatedAt,
    archivedAt: null,
    readOnly: false,
  };
}

export function toSkillProposalInboxItem(proposal: {
  id: string;
  skillName: string;
  baseVersion: number | null;
  rationale: string;
  author: string;
  createdAt: string;
}): InboxItem {
  return {
    id: `${SKILL_PROPOSAL_ID_PREFIX}${proposal.id}`,
    kind: 'skill_update',
    title: `Update skill "${proposal.skillName}"`,
    text: proposal.rationale,
    fields: [
      { label: 'Skill', value: proposal.skillName },
      ...(proposal.baseVersion === null
        ? []
        : [{ label: 'Based on version', value: String(proposal.baseVersion) }]),
      { label: 'Proposed by', value: proposal.author },
    ],
    sourceKind: 'skill_proposal',
    sourceId: proposal.id,
    actorId: null,
    readAt: null,
    deliveredAt: null,
    createdAt: proposal.createdAt,
    archivedAt: null,
    readOnly: false,
  };
}

export function stripItemPrefix(id: string): string {
  if (id.startsWith(MEMORY_PROMOTION_ID_PREFIX)) {
    return id.slice(MEMORY_PROMOTION_ID_PREFIX.length);
  }
  if (id.startsWith(SKILL_PROPOSAL_ID_PREFIX)) {
    return id.slice(SKILL_PROPOSAL_ID_PREFIX.length);
  }
  if (id.startsWith(APPROVAL_ID_PREFIX)) {
    return id.slice(APPROVAL_ID_PREFIX.length);
  }
  if (id.startsWith('notification:')) {
    return id.slice('notification:'.length);
  }
  return id;
}
