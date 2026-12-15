import type {
  DepartmentMemberPatch,
  DepartmentMemberRecord,
} from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import type {
  NotificationAppendInput,
  NotificationAppendResult,
  NotificationRecord,
  NotificationUnreadSummary,
} from '../../domain/notifications/notification.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';

export class UnusedMemberships extends DepartmentMembershipPort {
  async listByOrg(): Promise<DepartmentMemberRecord[]> {
    return [];
  }
  async listByDepartment(): Promise<DepartmentMemberRecord[]> {
    return [];
  }
  async listByActor(): Promise<DepartmentMemberRecord[]> {
    return [];
  }
  async find(): Promise<DepartmentMemberRecord | null> {
    return null;
  }
  async upsert(): Promise<DepartmentMemberRecord> {
    throw new Error('membership upsert is not used');
  }
  async update(
    _orgId: string,
    _departmentId: string,
    _actorId: string,
    _patch: DepartmentMemberPatch,
  ): Promise<DepartmentMemberRecord | null> {
    return null;
  }
  async remove(): Promise<void> {}
}

export class ImmediateTransactions extends OrgTransactionPort {
  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return await work();
  }
  afterCommit(_orgId: string, work: () => void | Promise<void>): void {
    void work();
  }
}

export class UnusedNotifications extends NotificationStorePort {
  async append(_orgId: string, _input: NotificationAppendInput): Promise<NotificationAppendResult> {
    throw new Error('notifications are not used');
  }
  async list(): Promise<NotificationRecord[]> {
    return [];
  }
  async listForActor(): Promise<NotificationRecord[]> {
    return [];
  }
  async markRead(): Promise<NotificationRecord | null> {
    return null;
  }
  async markReadForActor(): Promise<NotificationRecord | null> {
    return null;
  }
  async markDeliveredForActor(): Promise<number> {
    return 0;
  }
  async markAllReadForActor(): Promise<number> {
    return 0;
  }
  async deleteForActor(): Promise<boolean> {
    return false;
  }
  async unreadCount(): Promise<number> {
    return 0;
  }
  async unreadCountForActor(): Promise<number> {
    return 0;
  }
  async unreadSummaryForActor(): Promise<NotificationUnreadSummary> {
    return { unread: 0, assignments: 0, mentions: 0 };
  }
}
