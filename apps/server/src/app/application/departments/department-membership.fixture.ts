import type { DepartmentMemberRole } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type {
  DepartmentMemberPatch,
  DepartmentMemberRecord,
  DepartmentPatch,
  DepartmentRecord,
} from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import type {
  NotificationAppendInput,
  NotificationAppendResult,
  NotificationListFilter,
  NotificationRecord,
  NotificationUnreadSummary,
} from '../../domain/notifications/notification.ts';
import { NotificationDeliveryEnqueuerPort } from '../../domain/notifications/notification-delivery-enqueuer.port.ts';
import type { NotificationEvent } from '../../domain/notifications/notification-events.port.ts';
import { NotificationEventsPort } from '../../domain/notifications/notification-events.port.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { createMemoryActorDirectory, NullActorLogger } from '../actors/actor-directory.fixture.ts';
import { NotificationService } from '../notifications/notification.service.ts';
import { DepartmentLeadRepair } from './department-lead-repair.ts';
import { DepartmentMembershipService } from './department-membership.service.ts';

export const ORG_ID = 'org-1';
export const NOW = '2026-01-01T00:00:00.000Z';

export function principal(capabilities: string[]): Principal {
  return { kind: 'user', userId: 'user-1', orgId: ORG_ID, capabilities, isHostAdmin: false };
}

export function agentRecord(id: string): AgentRecord {
  return {
    id,
    orgId: ORG_ID,
    name: `agent-${id}`,
    role: 'dev',
    instructions: '',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    defaultWorkspaceRef: null,
    config: {},
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export class FakeDepartments extends DepartmentRegistryPort {
  rows: DepartmentRecord[] = [];
  async list(orgId: string): Promise<DepartmentRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }
  async findById(orgId: string, id: string): Promise<DepartmentRecord | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.id === id);
  }
  async findByName(orgId: string, name: string): Promise<DepartmentRecord | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.name === name);
  }
  async insert(rec: DepartmentRecord): Promise<DepartmentRecord> {
    this.rows.push(rec);
    return rec;
  }
  async update(orgId: string, id: string, patch: DepartmentPatch): Promise<DepartmentRecord> {
    const found = await this.findById(orgId, id);
    if (!found) {
      throw new Error(`department ${id} not found`);
    }
    const updated = { ...found, ...patch, updatedAt: NOW };
    this.rows = this.rows.map((row) => (row.id === id ? updated : row));
    return updated;
  }
  async delete(orgId: string, id: string): Promise<void> {
    this.rows = this.rows.filter((row) => !(row.orgId === orgId && row.id === id));
  }
}

export class FakeMemberships extends DepartmentMembershipPort {
  rows: DepartmentMemberRecord[] = [];
  async listByOrg(orgId: string): Promise<DepartmentMemberRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }
  async listByDepartment(orgId: string, departmentId: string): Promise<DepartmentMemberRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId && row.departmentId === departmentId);
  }
  async listByActor(orgId: string, actorId: string): Promise<DepartmentMemberRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId && row.actorId === actorId);
  }
  async find(
    orgId: string,
    departmentId: string,
    actorId: string,
  ): Promise<DepartmentMemberRecord | null> {
    return (
      this.rows.find(
        (row) =>
          row.orgId === orgId && row.departmentId === departmentId && row.actorId === actorId,
      ) ?? null
    );
  }
  async upsert(member: DepartmentMemberRecord): Promise<DepartmentMemberRecord> {
    const existing = await this.find(member.orgId, member.departmentId, member.actorId);
    if (existing === null) {
      this.rows.push(member);
      return member;
    }
    const updated = { ...existing, role: member.role, isPrimary: member.isPrimary };
    this.rows = this.rows.map((row) => (row === existing ? updated : row));
    return updated;
  }
  async update(
    orgId: string,
    departmentId: string,
    actorId: string,
    patch: DepartmentMemberPatch,
  ): Promise<DepartmentMemberRecord | null> {
    const existing = await this.find(orgId, departmentId, actorId);
    if (existing === null) {
      return null;
    }
    const updated = { ...existing, ...patch };
    this.rows = this.rows.map((row) => (row === existing ? updated : row));
    return updated;
  }
  async remove(orgId: string, departmentId: string, actorId: string): Promise<void> {
    this.rows = this.rows.filter(
      (row) =>
        !(row.orgId === orgId && row.departmentId === departmentId && row.actorId === actorId),
    );
  }
}

export class ImmediateTransactions extends OrgTransactionPort {
  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return await work();
  }
  afterCommit(_orgId: string, work: () => void | Promise<void>): void {
    void work();
  }
}

export class FakeNotifications extends NotificationStorePort {
  readonly appended: NotificationAppendInput[] = [];
  async append(_orgId: string, input: NotificationAppendInput): Promise<NotificationAppendResult> {
    this.appended.push(input);
    return {
      record: {
        id: crypto.randomUUID(),
        orgId: ORG_ID,
        channel: input.channel,
        title: input.title,
        text: input.text,
        fields: input.fields,
        readAt: null,
        createdAt: NOW,
        instanceId: null,
        recipientActorId: input.recipientActorId ?? null,
        kind: input.kind ?? 'system',
        sourceKind: input.sourceKind ?? null,
        sourceId: input.sourceId ?? null,
        deliveredAt: null,
        archivedAt: null,
      },
      created: true,
    };
  }
  async list(_orgId: string, _filter?: NotificationListFilter): Promise<NotificationRecord[]> {
    return [];
  }
  async listForActor(
    _orgId: string,
    _actorId: string,
    _filter?: NotificationListFilter,
  ): Promise<NotificationRecord[]> {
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
  async archiveForActor(): Promise<NotificationRecord | null> {
    return null;
  }
  async unreadCount(): Promise<number> {
    return this.appended.length;
  }
  async unreadCountForActor(): Promise<number> {
    return 0;
  }
  async unreadSummaryForActor(): Promise<NotificationUnreadSummary> {
    return { unread: 0, assignments: 0, mentions: 0 };
  }
}

class NullNotificationEvents extends NotificationEventsPort {
  override subscribe(): () => void {
    return () => {};
  }
  override emit(_orgId: string, _event: NotificationEvent): void {}
}

class NullNotificationDeliveryEnqueuer extends NotificationDeliveryEnqueuerPort {
  override async enqueue(): Promise<void> {}
}

export interface MembershipHarness {
  departments: FakeDepartments;
  memberships: FakeMemberships;
  notifications: FakeNotifications;
  actors: ActorDirectoryPort;
  service: DepartmentMembershipService;
}

export function membershipHarness(): MembershipHarness {
  const env = createMemoryActorDirectory();
  env.agents.items = [agentRecord('agent-1')];
  const departments = new FakeDepartments();
  const memberships = new FakeMemberships();
  const notifications = new FakeNotifications();
  const transactions = new ImmediateTransactions();
  const notificationService = new NotificationService(
    notifications,
    new NullNotificationEvents(),
    new NullActorLogger(),
    transactions,
    new NullNotificationDeliveryEnqueuer(),
  );
  const leadRepair = new DepartmentLeadRepair(
    departments,
    memberships,
    env.actors,
    transactions,
    notificationService,
  );
  const service = new DepartmentMembershipService(
    departments,
    memberships,
    env.actors,
    transactions,
    leadRepair,
  );
  return {
    departments,
    memberships,
    notifications,
    actors: env.actors,
    service,
  };
}

export async function seedActor(
  actors: ActorDirectoryPort,
  kind: 'user' | 'agent',
  refId: string,
  displayName: string,
) {
  return actors.create({
    orgId: ORG_ID,
    kind,
    refId,
    displayName,
    handle: displayName.toLowerCase(),
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
  });
}

export function departmentRecord(
  id: string,
  name: string,
  parentId: string | null = null,
): DepartmentRecord {
  return {
    id,
    orgId: ORG_ID,
    name,
    kind: 'department',
    description: '',
    parentId,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function memberRecord(
  departmentId: string,
  actorId: string,
  role: DepartmentMemberRole,
  isPrimary: boolean,
  joinedAt = NOW,
): DepartmentMemberRecord {
  return { orgId: ORG_ID, departmentId, actorId, role, isPrimary, joinedAt };
}
