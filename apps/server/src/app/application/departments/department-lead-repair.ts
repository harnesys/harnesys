import { Injectable } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { NotificationService } from '../notifications/notification.service.ts';

@Injectable()
export class DepartmentLeadRepair {
  constructor(
    private readonly departments: DepartmentRegistryPort,
    private readonly memberships: DepartmentMembershipPort,
    private readonly actors: ActorDirectoryPort,
    private readonly transactions: OrgTransactionPort,
    private readonly notifications: NotificationService,
  ) {}

  async repair(orgId: string, departmentId: string): Promise<boolean> {
    const promoted = await this.promoteDeputy(orgId, departmentId);
    if (promoted) {
      return true;
    }
    const department = await this.departments.findById(orgId, departmentId);
    if (department !== undefined) {
      this.notifyLeaderless(orgId, department);
    }
    return false;
  }

  private async promoteDeputy(orgId: string, departmentId: string): Promise<boolean> {
    const deputies = (await this.memberships.listByDepartment(orgId, departmentId))
      .filter((member) => member.role === 'deputy')
      .sort(
        (left, right) =>
          left.joinedAt.localeCompare(right.joinedAt) || left.actorId.localeCompare(right.actorId),
      );
    for (const deputy of deputies) {
      const actor = await this.actors.findById(orgId, deputy.actorId);
      if (actor?.status !== 'active') {
        continue;
      }
      const updated = await this.memberships.update(orgId, departmentId, deputy.actorId, {
        role: 'lead',
      });
      if (updated !== null) {
        return true;
      }
    }
    return false;
  }

  private notifyLeaderless(orgId: string, department: DepartmentRecord): void {
    this.transactions.afterCommit(orgId, async () => {
      await this.notifications.notify({
        orgId,
        kind: 'structure',
        sourceKind: 'unit',
        sourceId: department.id,
        title: `Unit ${department.name} has no lead`,
        text: `The lead left and no active deputy was available. Open Structure, select ${department.name}, and set a lead so approvals and escalations have an accountable person.`,
        fields: [{ label: 'Unit', value: department.name }],
        recipientActorIds: [],
      });
    });
  }
}
