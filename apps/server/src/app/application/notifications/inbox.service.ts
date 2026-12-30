import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  InboxItem,
  InboxListQuery,
  InboxListResponse,
  InboxStatus,
} from '@harnesys/contracts';
import { ActorNotFound } from '../../domain/actor/actor.error.ts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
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
} from '../../domain/notifications/notification.ts';
import { NOTIFICATION_INBOX_MAX_LIMIT } from '../../domain/notifications/notification.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { SkillProposalsPort } from '../../domain/skills/skill-proposals.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { EligibleApprovalsReader } from '../approvals/eligible-approvals.reader.ts';
import { encodeCreatedAtCursor } from '../cursor.ts';
import {
  filterAfterCursor,
  notificationKindOf,
  promotionItemsIncluded,
  skillProposalItemsIncluded,
  stripItemPrefix,
  toApprovalInboxItem,
  toInboxItem,
  toPromotionInboxItem,
  toSkillProposalInboxItem,
} from './inbox-item-mappers.ts';
import { countPendingEligibleApprovals } from './notification-unread.service.ts';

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
    private readonly skillProposals: SkillProposalsPort,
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
    const includeSkillProposals = skillProposalItemsIncluded(input.query, archived);
    const rawNotifications = includeNotifications
      ? await this.notifications.listForActor(input.orgId, actor.id, {
          limit: limit + 1,
          unread: !archived && input.query.status !== 'history',
          archived,
          ...(notificationKind === undefined ? {} : { kind: notificationKind }),
          ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
        })
      : [];
    const notifications = rawNotifications.filter((row) => row.kind !== 'skill_update');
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
    const allSkillProposalItems = await this.skillProposalItemsIf(
      includeSkillProposals,
      input.orgId,
    );
    const skillProposalItems = filterAfterCursor(allSkillProposalItems, input.cursor);
    const merged = [
      ...notifications.map(toInboxItem),
      ...approvals.map(toApprovalInboxItem),
      ...promotionItems,
      ...skillProposalItems,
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
    const rawNotificationUnread = await this.notifications.unreadCountForActor(
      input.orgId,
      actor.id,
    );
    const hiddenSkillNotificationUnread = await this.notifications.unreadCountForActor(
      input.orgId,
      actor.id,
      'skill_update',
    );
    const notificationUnread = Math.max(0, rawNotificationUnread - hiddenSkillNotificationUnread);
    const filteredNotificationUnread = await this.filteredNotificationUnread(
      input.orgId,
      actor.id,
      includeNotifications,
      notificationKind,
      notificationUnread,
    );
    const unread =
      filteredNotificationUnread +
      approvalUnread +
      allPromotionItems.length +
      allSkillProposalItems.length;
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

  private async skillProposalItemsIf(enabled: boolean, orgId: string): Promise<InboxItem[]> {
    if (!enabled) {
      return [];
    }
    const proposals = await this.skillProposals.list(orgId, { status: 'pending' });
    return proposals.map(toSkillProposalInboxItem);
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
