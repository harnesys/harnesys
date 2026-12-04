import { Injectable } from '@harnesys/brix';
import type { DepartmentMemberRole } from '@harnesys/contracts';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { DepartmentMembershipConflictException } from '../../domain/department/department.error.ts';
import type {
  DepartmentMemberPatch,
  DepartmentMemberRecord,
} from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isDatabaseBusy, isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { DepartmentMembersTable, OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class DepartmentMembershipAdapter extends DepartmentMembershipPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async listByOrg(orgId: string): Promise<DepartmentMemberRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('department_members')
      .selectAll()
      .where('org_id', '=', orgId)
      .orderBy('joined_at', 'asc')
      .orderBy('actor_id', 'asc')
      .execute();
    return rows.map(toRecord);
  }

  async listByDepartment(orgId: string, departmentId: string): Promise<DepartmentMemberRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('department_members')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('department_id', '=', departmentId)
      .orderBy('joined_at', 'asc')
      .orderBy('actor_id', 'asc')
      .execute();
    return rows.map(toRecord);
  }

  async listByActor(orgId: string, actorId: string): Promise<DepartmentMemberRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('department_members')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('actor_id', '=', actorId)
      .orderBy('joined_at', 'asc')
      .orderBy('department_id', 'asc')
      .execute();
    return rows.map(toRecord);
  }

  async find(
    orgId: string,
    departmentId: string,
    actorId: string,
  ): Promise<DepartmentMemberRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('department_members')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('department_id', '=', departmentId)
      .where('actor_id', '=', actorId)
      .executeTakeFirst();
    return row === undefined ? null : toRecord(row);
  }

  async upsert(member: DepartmentMemberRecord): Promise<DepartmentMemberRecord> {
    const session = await this.provider.openOrg(member.orgId);
    try {
      const row = await this.writeExecutor(member.orgId, session)
        .insertInto('department_members')
        .values({
          org_id: member.orgId,
          department_id: member.departmentId,
          actor_id: member.actorId,
          role: member.role,
          is_primary: member.isPrimary ? 1 : 0,
          joined_at: member.joinedAt,
        })
        .onConflict((conflict) =>
          conflict.columns(['org_id', 'department_id', 'actor_id']).doUpdateSet({
            role: member.role,
            is_primary: member.isPrimary ? 1 : 0,
          }),
        )
        .returningAll()
        .executeTakeFirst();
      if (row === undefined) {
        throw new DepartmentMembershipConflictException(
          `department membership ${member.departmentId}/${member.actorId} was not stored`,
        );
      }
      return toRecord(row);
    } catch (err) {
      throw mapMembershipError(err);
    }
  }

  async update(
    orgId: string,
    departmentId: string,
    actorId: string,
    patch: DepartmentMemberPatch,
  ): Promise<DepartmentMemberRecord | null> {
    const session = await this.provider.openOrg(orgId);
    try {
      const set: { role?: string; is_primary?: number } = {};
      if (patch.role !== undefined) {
        set.role = patch.role;
      }
      if (patch.isPrimary !== undefined) {
        set.is_primary = patch.isPrimary ? 1 : 0;
      }
      if (Object.keys(set).length === 0) {
        return this.find(orgId, departmentId, actorId);
      }
      const row = await this.writeExecutor(orgId, session)
        .updateTable('department_members')
        .set(set)
        .where('org_id', '=', orgId)
        .where('department_id', '=', departmentId)
        .where('actor_id', '=', actorId)
        .returningAll()
        .executeTakeFirst();
      return row === undefined ? null : toRecord(row);
    } catch (err) {
      throw mapMembershipError(err);
    }
  }

  async remove(orgId: string, departmentId: string, actorId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writeExecutor(orgId, session)
      .deleteFrom('department_members')
      .where('org_id', '=', orgId)
      .where('department_id', '=', departmentId)
      .where('actor_id', '=', actorId)
      .execute();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return writeExecutorFor(orgId, session);
  }
}

function toRecord(row: Selectable<DepartmentMembersTable>): DepartmentMemberRecord {
  return {
    orgId: row.org_id,
    departmentId: row.department_id,
    actorId: row.actor_id,
    role: row.role as DepartmentMemberRole,
    isPrimary: row.is_primary !== 0,
    joinedAt: row.joined_at,
  };
}

function mapMembershipError(err: unknown): never {
  if (isUniqueViolation(err)) {
    throw new DepartmentMembershipConflictException();
  }
  if (isDatabaseBusy(err)) {
    throw new DepartmentMembershipConflictException('database busy, retry');
  }
  throw err;
}
