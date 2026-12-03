import type {
  DepartmentMemberPatch,
  DepartmentMemberRecord,
  DepartmentPatch,
  DepartmentRecord,
} from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import type { MembershipRecord } from '../../domain/identity/membership-repository.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import type { UpsertMembershipInput } from '../../domain/identity/user-repository.port.ts';
import {
  createMemoryActorDirectory,
  type MemoryActorStore,
  type MemoryAgentRegistry,
  type MemoryMembershipRepository,
  type MemoryUserRepository,
} from '../actors/actor-directory.fixture.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { NotificationTargetResolver } from './notification-target.resolver.ts';

export class MemoryDepartments extends DepartmentRegistryPort {
  items: DepartmentRecord[] = [];

  async list(orgId: string): Promise<DepartmentRecord[]> {
    return this.items.filter((department) => department.orgId === orgId);
  }

  async findById(orgId: string, id: string): Promise<DepartmentRecord | undefined> {
    return this.items.find((department) => department.orgId === orgId && department.id === id);
  }

  async findByName(orgId: string, name: string): Promise<DepartmentRecord | undefined> {
    return this.items.find((department) => department.orgId === orgId && department.name === name);
  }

  async insert(record: DepartmentRecord): Promise<DepartmentRecord> {
    this.items.push(record);
    return record;
  }

  async update(_orgId: string, id: string, patch: DepartmentPatch): Promise<DepartmentRecord> {
    const index = this.items.findIndex((department) => department.id === id);
    const current = this.items[index];
    if (current === undefined) {
      throw new Error(`department not found: ${id}`);
    }
    const updated = { ...current, ...patch };
    this.items[index] = updated;
    return updated;
  }

  async delete(_orgId: string, id: string): Promise<void> {
    this.items = this.items.filter((department) => department.id !== id);
  }
}

export class MemoryDepartmentMemberships extends DepartmentMembershipPort {
  items: DepartmentMemberRecord[] = [];

  async listByOrg(orgId: string): Promise<DepartmentMemberRecord[]> {
    return this.items.filter((member) => member.orgId === orgId);
  }

  async listByDepartment(orgId: string, departmentId: string): Promise<DepartmentMemberRecord[]> {
    return this.items.filter(
      (member) => member.orgId === orgId && member.departmentId === departmentId,
    );
  }

  async listByActor(orgId: string, actorId: string): Promise<DepartmentMemberRecord[]> {
    return this.items.filter((member) => member.orgId === orgId && member.actorId === actorId);
  }

  async find(
    orgId: string,
    departmentId: string,
    actorId: string,
  ): Promise<DepartmentMemberRecord | null> {
    return (
      this.items.find(
        (member) =>
          member.orgId === orgId &&
          member.departmentId === departmentId &&
          member.actorId === actorId,
      ) ?? null
    );
  }

  async upsert(member: DepartmentMemberRecord): Promise<DepartmentMemberRecord> {
    this.items = this.items.filter(
      (row) =>
        !(
          row.orgId === member.orgId &&
          row.departmentId === member.departmentId &&
          row.actorId === member.actorId
        ),
    );
    this.items.push(member);
    return member;
  }

  async update(
    orgId: string,
    departmentId: string,
    actorId: string,
    patch: DepartmentMemberPatch,
  ): Promise<DepartmentMemberRecord | null> {
    const index = this.items.findIndex(
      (member) =>
        member.orgId === orgId &&
        member.departmentId === departmentId &&
        member.actorId === actorId,
    );
    const current = this.items[index];
    if (current === undefined) {
      return null;
    }
    const updated = { ...current, ...patch };
    this.items[index] = updated;
    return updated;
  }

  async remove(orgId: string, departmentId: string, actorId: string): Promise<void> {
    this.items = this.items.filter(
      (member) =>
        !(
          member.orgId === orgId &&
          member.departmentId === departmentId &&
          member.actorId === actorId
        ),
    );
  }
}

export interface NotificationTargetHarness {
  resolver: NotificationTargetResolver;
  actors: MemoryActorStore;
  agents: MemoryAgentRegistry;
  directory: ActorDirectory;
  memberships: MemoryMembershipRepository;
  users: MemoryUserRepository;
  departments: MemoryDepartments;
  departmentMembers: MemoryDepartmentMemberships;
  orgMemberships: MembershipRepository;
}

export function notificationTargetHarness(): NotificationTargetHarness {
  const env = createMemoryActorDirectory();
  const departments = new MemoryDepartments();
  const departmentMembers = new MemoryDepartmentMemberships();
  const orgMemberships = new DelegatingMemberships(env.memberships);
  const resolver = new NotificationTargetResolver(
    env.actors,
    env.directory,
    departments,
    departmentMembers,
    orgMemberships,
  );
  return {
    resolver,
    actors: env.actors,
    agents: env.agents,
    directory: env.directory,
    memberships: env.memberships,
    users: env.users,
    departments,
    departmentMembers,
    orgMemberships,
  };
}

class DelegatingMemberships extends MembershipRepository {
  constructor(private readonly base: MembershipRepository) {
    super();
  }

  async upsert(membership: UpsertMembershipInput): Promise<void> {
    await this.base.upsert(membership);
  }

  async upsertSync(membership: MembershipRecord): Promise<void> {
    await this.base.upsertSync(membership);
  }

  async findByUserAndOrg(userId: string, orgId: string): Promise<MembershipRecord | null> {
    return await this.base.findByUserAndOrg(userId, orgId);
  }

  async listByUser(userId: string): Promise<MembershipRecord[]> {
    return await this.base.listByUser(userId);
  }

  async listByOrg(orgId: string): Promise<MembershipRecord[]> {
    return await this.base.listByOrg(orgId);
  }

  async remove(userId: string, orgId: string): Promise<void> {
    await this.base.remove(userId, orgId);
  }
}
