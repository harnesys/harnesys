import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import { isActivePerson } from '../../domain/approval/approval-eligibility.ts';
import type { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import type { NotificationDeliveryJob } from '../../domain/notifications/notification-delivery.ts';
import {
  loadSweepActor,
  loadSweepSnapshot,
  type NotificationUnreadSweepCache,
} from './notification-unread.service.ts';

export async function approvalDeliveryDropReason(
  approvals: ApprovalStorePort,
  authority: ApprovalAuthorityPort,
  actors: ActorDirectoryPort,
  job: NotificationDeliveryJob,
  cache: NotificationUnreadSweepCache,
): Promise<string | null> {
  if (job.snapshot.kind !== 'approval' && job.snapshot.sourceKind !== 'approval') {
    return null;
  }
  const sourceId = job.snapshot.sourceId;
  const approval = sourceId === null ? null : await approvals.get(job.orgId, sourceId);
  if (approval === null || approval.status !== 'pending') {
    return 'approval_not_pending';
  }
  if (approval.archivedAt !== null) {
    return 'approval_archived';
  }
  const actor = await loadSweepActor(actors, job.orgId, job.actorId, cache);
  if (actor === null || !isActivePerson(actor)) {
    return 'approval_not_eligible';
  }
  const snapshot = await loadSweepSnapshot(authority, job.orgId, cache);
  if (!authority.canDecideWith(snapshot, actor, approval)) {
    return 'approval_not_eligible';
  }
  return null;
}
