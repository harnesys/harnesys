import { Injectable } from '@harnesys/brix';
import type { DepartmentMemberRole } from '@harnesys/contracts';
import { ActorDeparted, ActorInactive, ActorNotFound } from '../../domain/actor/actor.error.ts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import {
  DepartmentMembershipValidationException,
  DepartmentNotFoundException,
} from '../../domain/department/department.error.ts';
import type {
  DepartmentMemberRecord,
  DepartmentRecord,
} from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { DepartmentLeadRepair } from './department-lead-repair.ts';

export interface AddDepartmentMemberInput {
  orgId: string;
  departmentId: string;
  actorId: string;
  role: DepartmentMemberRole;
  isPrimary: boolean;
}

export interface UpdateDepartmentMemberInput {
  orgId: string;
  departmentId: string;
  actorId: string;
  role?: DepartmentMemberRole;
  isPrimary?: boolean;
}

export interface RemoveDepartmentMemberInput {
  orgId: string;
  departmentId: string;
  actorId: string;
}

export interface SetPrimaryUnitInput {
  orgId: string;
  actorId: string;
  departmentId: string | null;
}

@Injectable()
export class DepartmentMembershipService {
  constructor(
    private readonly departments: DepartmentRegistryPort,
    private readonly memberships: DepartmentMembershipPort,
    private readonly actors: ActorDirectoryPort,
    private readonly transactions: OrgTransactionPort,
    private readonly leadRepair: DepartmentLeadRepair,
  ) {}

  async add(input: AddDepartmentMemberInput): Promise<DepartmentMemberRecord> {
    await this.requireDepartment(input.orgId, input.departmentId);
    return this.transactions.runInTransaction(input.orgId, async () => {
      await this.requireActiveActor(input.orgId, input.actorId);
      const existing = await this.memberships.find(input.orgId, input.departmentId, input.actorId);
      if (existing !== null) {
        return this.reconcileExisting(existing, input);
      }
      if (input.role === 'lead' || input.isPrimary) {
        await this.clearConflicts(
          input.orgId,
          input.departmentId,
          input.actorId,
          input.role,
          input.isPrimary,
        );
      }
      return this.memberships.upsert({
        orgId: input.orgId,
        departmentId: input.departmentId,
        actorId: input.actorId,
        role: input.role,
        isPrimary: input.isPrimary,
        joinedAt: new Date().toISOString(),
      });
    });
  }

  async update(input: UpdateDepartmentMemberInput): Promise<DepartmentMemberRecord> {
    await this.requireDepartment(input.orgId, input.departmentId);
    return this.transactions.runInTransaction(input.orgId, async () => {
      const existing = await this.memberships.find(input.orgId, input.departmentId, input.actorId);
      if (existing === null) {
        throw new DepartmentMembershipValidationException(
          `actor ${input.actorId} is not a member of department ${input.departmentId}`,
        );
      }
      const role = input.role ?? existing.role;
      const isPrimary = input.isPrimary ?? existing.isPrimary;
      if (role === 'lead' && existing.role !== 'lead') {
        await this.clearConflicts(
          input.orgId,
          input.departmentId,
          input.actorId,
          'lead',
          isPrimary,
        );
      } else if (isPrimary && !existing.isPrimary) {
        await this.clearPrimary(input.orgId, input.actorId);
      }
      const updated = await this.memberships.update(
        input.orgId,
        input.departmentId,
        input.actorId,
        { role, isPrimary },
      );
      if (updated === null) {
        throw new DepartmentMembershipValidationException(
          `membership ${input.departmentId}/${input.actorId} disappeared`,
        );
      }
      if (existing.role === 'lead' && role !== 'lead') {
        await this.leadRepair.repair(input.orgId, input.departmentId);
      }
      return updated;
    });
  }

  async remove(input: RemoveDepartmentMemberInput): Promise<void> {
    await this.transactions.runInTransaction(input.orgId, async () => {
      const existing = await this.memberships.find(input.orgId, input.departmentId, input.actorId);
      if (existing === null) {
        return;
      }
      await this.memberships.remove(input.orgId, input.departmentId, input.actorId);
      if (existing.role === 'lead') {
        await this.leadRepair.repair(input.orgId, input.departmentId);
      }
    });
  }

  async setLead(
    orgId: string,
    departmentId: string,
    actorId: string | null,
  ): Promise<DepartmentMemberRecord | null> {
    await this.requireDepartment(orgId, departmentId);
    return this.transactions.runInTransaction(orgId, async () => {
      const current = await this.leadOf(orgId, departmentId);
      if (actorId === null) {
        if (current === null) {
          return null;
        }
        await this.memberships.update(orgId, departmentId, current.actorId, {
          role: 'member',
        });
        await this.leadRepair.repair(orgId, departmentId);
        return null;
      }
      await this.requireActiveActor(orgId, actorId);
      if (current?.actorId === actorId) {
        return current;
      }
      if (current !== null) {
        await this.memberships.update(orgId, departmentId, current.actorId, {
          role: 'member',
        });
      }
      const existing = await this.memberships.find(orgId, departmentId, actorId);
      if (existing !== null) {
        return this.memberships.upsert({ ...existing, role: 'lead' });
      }
      const created = await this.memberships.upsert({
        orgId,
        departmentId,
        actorId,
        role: 'lead',
        isPrimary: false,
        joinedAt: new Date().toISOString(),
      });
      await this.assertLeadOf(orgId, departmentId, actorId);
      return created;
    });
  }

  async setPrimary(input: SetPrimaryUnitInput): Promise<void> {
    await this.transactions.runInTransaction(input.orgId, async () => {
      if (input.departmentId === null) {
        await this.clearPrimary(input.orgId, input.actorId);
        return;
      }
      await this.requireDepartment(input.orgId, input.departmentId);
      await this.requireActiveActor(input.orgId, input.actorId);
      await this.clearPrimary(input.orgId, input.actorId);
      const existing = await this.memberships.find(input.orgId, input.departmentId, input.actorId);
      if (existing !== null) {
        await this.memberships.update(input.orgId, input.departmentId, input.actorId, {
          isPrimary: true,
        });
        return;
      }
      await this.memberships.upsert({
        orgId: input.orgId,
        departmentId: input.departmentId,
        actorId: input.actorId,
        role: 'member',
        isPrimary: true,
        joinedAt: new Date().toISOString(),
      });
    });
  }

  async removeActor(orgId: string, actorId: string): Promise<number> {
    return this.transactions.runInTransaction(orgId, async () => {
      const rows = await this.memberships.listByActor(orgId, actorId);
      for (const row of rows) {
        await this.memberships.remove(orgId, row.departmentId, actorId);
        if (row.role === 'lead') {
          await this.leadRepair.repair(orgId, row.departmentId);
        }
      }
      return rows.length;
    });
  }

  private async reconcileExisting(
    existing: DepartmentMemberRecord,
    input: AddDepartmentMemberInput,
  ): Promise<DepartmentMemberRecord> {
    if (input.role === 'lead' && existing.role !== 'lead') {
      return this.promoteToLead(existing, input.isPrimary);
    }
    if (input.isPrimary && !existing.isPrimary) {
      await this.clearPrimary(input.orgId, input.actorId);
      const updated = await this.memberships.update(
        input.orgId,
        input.departmentId,
        input.actorId,
        { isPrimary: true },
      );
      return updated ?? existing;
    }
    return existing;
  }

  private async promoteToLead(
    existing: DepartmentMemberRecord,
    isPrimary: boolean,
  ): Promise<DepartmentMemberRecord> {
    await this.clearConflicts(
      existing.orgId,
      existing.departmentId,
      existing.actorId,
      'lead',
      isPrimary,
    );
    const updated = await this.memberships.update(
      existing.orgId,
      existing.departmentId,
      existing.actorId,
      { role: 'lead', isPrimary: isPrimary ? true : existing.isPrimary },
    );
    if (updated === null) {
      throw new DepartmentMembershipValidationException(
        `membership ${existing.departmentId}/${existing.actorId} disappeared`,
      );
    }
    return updated;
  }

  private async clearConflicts(
    orgId: string,
    departmentId: string,
    actorId: string,
    role: DepartmentMemberRole,
    isPrimary: boolean,
  ): Promise<void> {
    if (role === 'lead') {
      const current = await this.leadOf(orgId, departmentId);
      if (current !== null && current.actorId !== actorId) {
        await this.memberships.update(orgId, departmentId, current.actorId, {
          role: 'member',
        });
      }
    }
    if (isPrimary) {
      await this.clearPrimary(orgId, actorId);
    }
  }

  private async clearPrimary(orgId: string, actorId: string): Promise<void> {
    const rows = await this.memberships.listByActor(orgId, actorId);
    for (const row of rows) {
      if (row.isPrimary) {
        await this.memberships.update(orgId, row.departmentId, actorId, {
          isPrimary: false,
        });
      }
    }
  }

  private async leadOf(
    orgId: string,
    departmentId: string,
  ): Promise<DepartmentMemberRecord | null> {
    const members = await this.memberships.listByDepartment(orgId, departmentId);
    return members.find((member) => member.role === 'lead') ?? null;
  }

  private async assertLeadOf(orgId: string, departmentId: string, actorId: string): Promise<void> {
    const lead = await this.leadOf(orgId, departmentId);
    if (lead?.actorId !== actorId) {
      throw new DepartmentMembershipValidationException(
        `department ${departmentId} lead could not be changed`,
      );
    }
  }

  private async requireDepartment(orgId: string, departmentId: string): Promise<DepartmentRecord> {
    const department = await this.departments.findById(orgId, departmentId);
    if (department === undefined) {
      throw new DepartmentNotFoundException(departmentId);
    }
    return department;
  }

  private async requireActiveActor(orgId: string, actorId: string): Promise<ActorRecord> {
    const actor = await this.actors.findById(orgId, actorId);
    if (actor === null) {
      throw new ActorNotFound(actorId);
    }
    if (actor.status === 'departed') {
      throw new ActorDeparted(actorId);
    }
    if (actor.status !== 'active') {
      throw new ActorInactive(actorId);
    }
    return actor;
  }
}
