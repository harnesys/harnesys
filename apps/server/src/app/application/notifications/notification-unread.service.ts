import { Injectable } from '@harnesys/brix';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import {
  type ApprovalEligibilitySnapshot,
  isActivePerson,
} from '../../domain/approval/approval-eligibility.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { EligibleApprovalsReader } from '../approvals/eligible-approvals.reader.ts';

export interface NotificationUnreadSweepCache {
  snapshot?: ApprovalEligibilitySnapshot;
  actors: Map<string, ActorRecord | null>;
  approvalCounts: Map<string, number>;
}

export function createNotificationUnreadSweepCache(): NotificationUnreadSweepCache {
  return {
    actors: new Map(),
    approvalCounts: new Map(),
  };
}

export async function loadSweepSnapshot(
  authority: ApprovalAuthorityPort,
  orgId: string,
  cache: NotificationUnreadSweepCache,
): Promise<ApprovalEligibilitySnapshot> {
  if (cache.snapshot !== undefined) {
    return cache.snapshot;
  }
  const snapshot = await authority.snapshot(orgId);
  cache.snapshot = snapshot;
  return snapshot;
}

export async function loadSweepActor(
  actors: ActorDirectoryPort,
  orgId: string,
  actorId: string,
  cache: NotificationUnreadSweepCache,
): Promise<ActorRecord | null> {
  if (cache.actors.has(actorId)) {
    return cache.actors.get(actorId) ?? null;
  }
  const actor = await actors.findById(orgId, actorId);
  cache.actors.set(actorId, actor);
  return actor;
}

export async function countPendingEligibleApprovals(
  eligibleApprovals: EligibleApprovalsReader,
  orgId: string,
  actor: ActorRecord | null,
  snapshot: () => Promise<ApprovalEligibilitySnapshot> | ApprovalEligibilitySnapshot,
): Promise<number> {
  if (actor === null || !isActivePerson(actor)) {
    return 0;
  }
  return await eligibleApprovals.count({
    orgId,
    actor,
    snapshot: await snapshot(),
    filter: { status: 'pending', archived: false },
  });
}

@Injectable()
export class NotificationUnreadService {
  constructor(
    private readonly notifications: NotificationStorePort,
    private readonly authority: ApprovalAuthorityPort,
    private readonly eligibleApprovals: EligibleApprovalsReader,
    private readonly actors: ActorDirectoryPort,
  ) {}

  createSweepCache(): NotificationUnreadSweepCache {
    return createNotificationUnreadSweepCache();
  }

  async forActor(
    orgId: string,
    actorId: string,
    cache?: NotificationUnreadSweepCache,
  ): Promise<number> {
    const notificationUnread = await this.notifications.unreadCountForActor(orgId, actorId);
    const sweep = cache ?? createNotificationUnreadSweepCache();
    const actor = await loadSweepActor(this.actors, orgId, actorId, sweep);
    let approvalUnread = sweep.approvalCounts.get(actorId);
    if (approvalUnread === undefined) {
      approvalUnread = await countPendingEligibleApprovals(
        this.eligibleApprovals,
        orgId,
        actor,
        () => loadSweepSnapshot(this.authority, orgId, sweep),
      );
      sweep.approvalCounts.set(actorId, approvalUnread);
    }
    return notificationUnread + approvalUnread;
  }
}
