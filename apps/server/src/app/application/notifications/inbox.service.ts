import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  InboxItem,
  InboxItemKind,
  InboxListQuery,
  InboxListResponse,
  InboxStatus,
} from '@harnesys/contracts';
import { ActorNotFound } from '../../domain/actor/actor.error.ts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { PromotionPendingSummary } from '../../domain/agent/agent-memory.port.ts';
import { AgentPromotionStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { ApprovalListFilter, ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import type { ApprovalEligibilitySnapshot } from '../../domain/approval/approval-eligibility.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  InboxItemNotFound,
  NotificationNotFound,
} from '../../domain/notifications/notification.error.ts';
import type {
  NotificationCursor,
  NotificationKind,
  NotificationRecord,
} from '../../domain/notifications/notification.ts';
import { NOTIFICATION_INBOX_MAX_LIMIT } from '../../domain/notifications/notification.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { EligibleApprovalsReader } from '../approvals/eligible-approvals.reader.ts';
import { encodeCreatedAtCursor } from '../cursor.ts';
import { countPendingEligibleApprovals } from './notification-unread.service.ts';

const APPROVAL_ID_PREFIX = 'approval:';
const MEMORY_PROMOTION_ID_PREFIX = 'memory_promotion:';

export interface InboxListInput {
  principal: Principal;
  orgId: string;
  query: InboxListQuery;
  cursor?: NotificationCursor;
}

interface VisibleApprovalInput {
  orgId: string;
  actor: ActorRecord;
  status: InboxStatus;
  archived: boolean;
  limit: number;
  snapshot: ApprovalEligibilitySnapshot;
  cursor?: NotificationCursor;
}

@Injectable()
export class InboxService {
  constructor(
    private readonly notifications: NotificationStorePort,
    private readonly approvals: EligibleApprovalsReader,
    private readonly authority: ApprovalAuthorityPort,
    private readonly actors: ActorDirectory,
    private readonly agents: AgentRegistryPort,
    private readonly promotions: AgentPromotionStorePort,
  ) {}

  async list(input: InboxListInput): Promise<InboxListResponse> {
    const actor = await this.actorOf(input.principal, input.orgId);
    const limit = Math.min(input.query.limit, NOTIFICATION_INBOX_MAX_LIMIT);
    const archived = input.query.archived === 'true';
    const kind = input.query.kind;
    const notificationKind = notificationKindOf(kind);
    const includeNotifications = notificationKind !== null;
    const includeApprovals = kind === undefined || kind === 'approval';
    const includePromotions = promotionItemsIncluded(input.query, archived);
    const notifications = includeNotifications
      ? await this.notifications.listForActor(input.orgId, actor.id, {
          limit: limit + 1,
          unread: !archived && input.query.status !== 'history',
          archived,
          ...(notificationKind === undefined ? {} : { kind: notificationKind }),
          ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
        })
      : [];
    const approvalSnapshot = includeApprovals ? await this.authority.snapshot(input.orgId) : null;
    const approvals =
      approvalSnapshot === null
        ? []
        : await this.visibleApprovals({
            orgId: input.orgId,
            actor,
            status: input.query.status,
            archived,
            limit: limit + 1,
            snapshot: approvalSnapshot,
            ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
          });
    const allPromotionItems = await this.promotionItemsIf(includePromotions, input.orgId);
    const promotionItems = filterAfterCursor(allPromotionItems, input.cursor);
    const merged = [
      ...notifications.map(toInboxItem),
      ...approvals.map(toApprovalInboxItem),
      ...promotionItems,
    ].sort(
      (left, right) =>
        right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id),
    );
    const page = merged.slice(0, limit);
    const last = page.at(-1);
    const approvalUnread =
      approvalSnapshot === null
        ? 0
        : await countPendingEligibleApprovals(
            this.approvals,
            input.orgId,
            actor,
            () => approvalSnapshot,
          );
    const notificationUnread = await this.notifications.unreadCountForActor(input.orgId, actor.id);
    const filteredNotificationUnread = await this.filteredNotificationUnread(
      input.orgId,
      actor.id,
      includeNotifications,
      notificationKind,
      notificationUnread,
    );
    const unread = filteredNotificationUnread + approvalUnread + allPromotionItems.length;
    return {
      items: page,
      unread,
      notificationUnread,
      nextCursor:
        merged.length > limit && last !== undefined
          ? encodeCreatedAtCursor({
              createdAt: last.createdAt,
              id: stripItemPrefix(last.id),
            })
          : null,
    };
  }

  async markRead(principal: Principal, orgId: string, id: string): Promise<void> {
    const actor = await this.actorOf(principal, orgId);
    const record = await this.notifications.markReadForActor(orgId, id, actor.id);
    if (record === null) {
      throw new InboxItemNotFound(id);
    }
  }

  async markAllRead(principal: Principal, orgId: string): Promise<number> {
    const actor = await this.actorOf(principal, orgId);
    return await this.notifications.markAllReadForActor(orgId, actor.id);
  }

  async delete(principal: Principal, orgId: string, id: string): Promise<void> {
    const actor = await this.actorOf(principal, orgId);
    const deleted = await this.notifications.deleteForActor(orgId, id, actor.id);
    if (!deleted) {
      throw new NotificationNotFound(id);
    }
  }

  async archiveNotification(
    principal: Principal,
    orgId: string,
    id: string,
    archived: boolean,
  ): Promise<void> {
    const actor = await this.actorOf(principal, orgId);
    const record = await this.notifications.archiveForActor(orgId, id, actor.id, archived);
    if (record === null) {
      throw new NotificationNotFound(id);
    }
  }

  private async promotionItemsIf(enabled: boolean, orgId: string): Promise<InboxItem[]> {
    if (!enabled) {
      return [];
    }
    return await this.promotionItems(orgId);
  }

  private async promotionItems(orgId: string): Promise<InboxItem[]> {
    const summaries = await this.promotions.pendingSummary(orgId);
    if (summaries.length === 0) {
      return [];
    }
    const agents = await this.agents.list(orgId);
    const agentByName = new Map(agents.map((agent) => [agent.name, agent]));
    return summaries.flatMap((summary) => {
      const agent = agentByName.get(summary.agentName);
      return agent === undefined ? [] : [toPromotionInboxItem(agent.id, agent.name, summary)];
    });
  }

  private async filteredNotificationUnread(
    orgId: string,
    actorId: string,
    includeNotifications: boolean,
    notificationKind: NotificationKind | null | undefined,
    totalNotificationUnread: number,
  ): Promise<number> {
    if (!includeNotifications || notificationKind === null) {
      return 0;
    }
    if (notificationKind === undefined) {
      return totalNotificationUnread;
    }
    return await this.notifications.unreadCountForActor(orgId, actorId, notificationKind);
  }

  private async visibleApprovals(input: VisibleApprovalInput): Promise<ApprovalRecord[]> {
    let filter: ApprovalListFilter;
    if (input.archived) {
      filter = { archived: true };
    } else if (input.status === 'history') {
      filter = { statuses: ['approved', 'denied', 'cancelled', 'superseded'], archived: false };
    } else {
      filter = { status: 'pending', archived: false };
    }
    return await this.approvals.list({
      orgId: input.orgId,
      actor: input.actor,
      snapshot: input.snapshot,
      filter,
      limit: input.limit,
      ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
    });
  }

  private async actorOf(principal: Principal, orgId: string): Promise<ActorRecord> {
    if (principal.kind !== 'user') {
      throw new ForbiddenException('A user session is required to read the inbox');
    }
    const actor = await this.actors.ensureUserActor(orgId, principal.userId);
    if (actor === null) {
      throw new ActorNotFound(principal.userId);
    }
    return actor;
  }
}

function toInboxItem(record: NotificationRecord): InboxItem {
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

function toApprovalInboxItem(row: ApprovalRecord): InboxItem {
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

function notificationKindOf(kind: InboxItemKind | undefined): NotificationKind | null | undefined {
  if (kind === undefined) {
    return undefined;
  }
  if (kind === 'approval' || kind === 'memory_promotion') {
    return null;
  }
  return kind;
}

function promotionItemsIncluded(query: InboxListQuery, archived: boolean): boolean {
  if (archived || query.status === 'history') {
    return false;
  }
  return query.kind === undefined || query.kind === 'memory_promotion';
}

function filterAfterCursor(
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

function toPromotionInboxItem(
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

function stripItemPrefix(id: string): string {
  if (id.startsWith(MEMORY_PROMOTION_ID_PREFIX)) {
    return id.slice(MEMORY_PROMOTION_ID_PREFIX.length);
  }
  if (id.startsWith(APPROVAL_ID_PREFIX)) {
    return id.slice(APPROVAL_ID_PREFIX.length);
  }
  if (id.startsWith('notification:')) {
    return id.slice('notification:'.length);
  }
  return id;
}
