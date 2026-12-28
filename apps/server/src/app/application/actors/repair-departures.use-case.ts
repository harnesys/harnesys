import { Injectable, Logger } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { NotificationDeliveryQueuePort } from '../../domain/notifications/notification-delivery-queue.port.ts';
import { NotificationPreferenceStorePort } from '../../domain/notifications/notification-preference-store.port.ts';
import { PushSubscriptionStorePort } from '../../domain/notifications/push-subscription-store.port.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { DepartmentMembershipService } from '../departments/department-membership.service.ts';
import { AssignmentService } from '../issues/assignment.service.ts';
import { ThreadDepartureService } from '../threads/thread-departure.service.ts';

export interface DepartureRepairSummary {
  orgs: number;
  failedOrgs: number;
  actors: number;
  units: number;
  assignments: number;
  threads: number;
  pushSubscriptions: number;
  notificationPreferences: number;
  notificationDeliveries: number;
}

@Injectable()
export class RepairDeparturesUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly actors: ActorDirectoryPort,
    private readonly unitMemberships: DepartmentMembershipPort,
    private readonly units: DepartmentMembershipService,
    private readonly issues: IssueRepositoryPort,
    private readonly assignments: AssignmentService,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly threadDepartures: ThreadDepartureService,
    private readonly pushSubscriptions: PushSubscriptionStorePort,
    private readonly notificationPreferences: NotificationPreferenceStorePort,
    private readonly notificationQueue: NotificationDeliveryQueuePort,
    private readonly logger: Logger,
  ) {}

  async execute(): Promise<DepartureRepairSummary> {
    const summary: DepartureRepairSummary = {
      orgs: 0,
      failedOrgs: 0,
      actors: 0,
      units: 0,
      assignments: 0,
      threads: 0,
      pushSubscriptions: 0,
      notificationPreferences: 0,
      notificationDeliveries: 0,
    };
    for (const org of this.store.list()) {
      summary.orgs += 1;
      try {
        const departed = (await this.actors.listAll(org.orgId)).filter(
          (actor) => actor.kind === 'user' && actor.status === 'departed',
        );
        for (const actor of departed) {
          await this.repairActor(org.orgId, actor.id, summary);
        }
      } catch (error) {
        summary.failedOrgs += 1;
        this.logger.warn(
          { orgId: org.orgId, error: error instanceof Error ? error.message : String(error) },
          'departure repair failed for org',
        );
      }
    }
    return summary;
  }

  private async repairActor(
    orgId: string,
    actorId: string,
    summary: DepartureRepairSummary,
  ): Promise<void> {
    const openAssignments = (await this.issues.listByOrg(orgId)).some(
      (issue) =>
        issue.assigneeActorId === actorId && issue.archivedAt === null && issue.closedAt === null,
    );
    const unitRows = await this.unitMemberships.listByActor(orgId, actorId);
    const threadIds = await this.threadMembers.listThreadIdsByActor(orgId, actorId);
    const deletedSubscriptions = await this.pushSubscriptions.deleteByActor(orgId, actorId);
    const deletedPreferences = await this.notificationPreferences.deleteByActor(orgId, actorId);
    const deletedDeliveries = await this.notificationQueue.deleteByActor(orgId, actorId);
    const cleanedNotifications = deletedSubscriptions + deletedPreferences + deletedDeliveries;
    if (
      !openAssignments &&
      unitRows.length === 0 &&
      threadIds.length === 0 &&
      cleanedNotifications === 0
    ) {
      return;
    }
    summary.actors += 1;
    summary.pushSubscriptions += deletedSubscriptions;
    summary.notificationPreferences += deletedPreferences;
    summary.notificationDeliveries += deletedDeliveries;
    if (unitRows.length > 0) {
      summary.units += await this.units.removeActor(orgId, actorId);
    }
    if (openAssignments) {
      const result = await this.assignments.departActor({ orgId, actorId });
      summary.assignments += result.issueIds.length;
    }
    if (threadIds.length > 0) {
      const result = await this.threadDepartures.departActor(orgId, actorId);
      summary.threads += result.threadIds.length;
    }
  }
}
