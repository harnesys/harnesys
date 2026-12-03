import { Injectable } from '@harnesys/brix';
import type {
  CapabilityScope,
  InboxToolAcknowledgeResult,
  InboxToolItem,
  InboxToolListInput,
  InboxToolListResult,
  InboxToolSummary,
} from 'harnesys';
import { InboxToolPort } from 'harnesys';
import { CollaborationActorResolver } from '../../application/actors/collaboration-actor.resolver.ts';
import type { NotificationRecord } from '../../domain/notifications/notification.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const ITEM_PREFIX = 'notification:';

@Injectable()
export class InboxToolAdapter extends InboxToolPort {
  constructor(
    private readonly notifications: NotificationStorePort,
    private readonly actors: CollaborationActorResolver,
  ) {
    super();
  }

  override async list(
    scope: CapabilityScope,
    input: InboxToolListInput = {},
  ): Promise<InboxToolListResult> {
    const actorId = await this.actorOf(scope);
    const limit = Math.min(Math.max(input.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
    const rows = await this.notifications.listForActor(scope.orgId, actorId, {
      limit,
      unread: input.includeRead !== true,
    });
    await this.notifications.markDeliveredForActor(
      scope.orgId,
      actorId,
      rows.map((row) => row.id),
    );
    return {
      items: rows.map(toItem),
      unread: await this.notifications.unreadCountForActor(scope.orgId, actorId),
    };
  }

  override async acknowledge(
    scope: CapabilityScope,
    ids: readonly string[],
  ): Promise<InboxToolAcknowledgeResult> {
    const actorId = await this.actorOf(scope);
    const rawIds = ids.map(stripPrefix);
    let acknowledged = 0;
    for (const id of rawIds) {
      const row = await this.notifications.markReadForActor(scope.orgId, id, actorId);
      if (row !== null) {
        acknowledged += 1;
      }
    }
    await this.notifications.markDeliveredForActor(scope.orgId, actorId, rawIds);
    return { acknowledged };
  }

  override async summary(scope: CapabilityScope): Promise<InboxToolSummary> {
    const actorId = await this.actorOf(scope);
    return await this.notifications.unreadSummaryForActor(scope.orgId, actorId);
  }

  private async actorOf(scope: CapabilityScope): Promise<string> {
    const agentId = scope.agentId;
    if (agentId.length === 0 || agentId === '_') {
      throw new Error('my_inbox needs a run agent scope; start it from an agent run');
    }
    const actorId = await this.actors.resolveAgentActorId(scope.orgId, agentId);
    return actorId;
  }
}

function toItem(row: NotificationRecord): InboxToolItem {
  return {
    id: `${ITEM_PREFIX}${row.id}`,
    kind: row.kind,
    title: row.title,
    text: row.text,
    sourceKind: row.sourceKind,
    sourceId: row.sourceId,
    createdAt: row.createdAt,
    readAt: row.readAt,
    deliveredAt: row.deliveredAt,
  };
}

function stripPrefix(id: string): string {
  return id.startsWith(ITEM_PREFIX) ? id.slice(ITEM_PREFIX.length) : id;
}
