import { Injectable } from '@harnesys/brix';
import type { DepartmentKind, DepartmentMemberRole } from '@harnesys/contracts';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { toDepartmentPublic } from '../../application/departments/department.helpers.ts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import {
  DepartmentConflictException,
  DepartmentNotFoundException,
} from '../../domain/department/department.error.ts';
import type {
  DepartmentMemberRecord,
  DepartmentPatch,
  DepartmentRecord,
} from '../../domain/department/department.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { DeskEventsPort } from '../../domain/desk/desk-events.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { toActorRecord } from '../org-sqlite/actor-directory.adapter.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isDatabaseBusy, isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';
import type {
  DepartmentMembersTable,
  DepartmentsTable,
  OrgDB,
} from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class DepartmentRegistryAdapter extends DepartmentRegistryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly deskEvents: DeskEventsPort,
  ) {
    super();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  async list(orgId: string): Promise<DepartmentRecord[]> {
    const session = await this.provider.openOrg(orgId);
    return this.listWithin(this.readExecutor(orgId, session), orgId);
  }

  async findById(orgId: string, id: string): Promise<DepartmentRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('departments')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row === undefined ? undefined : toRecord(row);
  }

  async findByName(orgId: string, name: string): Promise<DepartmentRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('departments')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('name', '=', name)
      .executeTakeFirst();
    return row === undefined ? undefined : toRecord(row);
  }

  async insert(rec: DepartmentRecord): Promise<DepartmentRecord> {
    const session = await this.provider.openOrg(rec.orgId);
    try {
      const record = await this.transactions.runInTransaction(
        rec.orgId,
        async () => this.insertWithin(writeExecutorFor(rec.orgId), rec),
        'department insert',
      );
      this.deskEvents.emit(rec.orgId, {
        type: 'department',
        department: await this.publicOf(this.readExecutor(rec.orgId, session), rec.orgId, record),
      });
      return record;
    } catch (err) {
      throw mapDepartmentConstraintError(err);
    }
  }

  private async insertWithin(
    executor: OrgExecutor,
    rec: DepartmentRecord,
  ): Promise<DepartmentRecord> {
    const row = await executor
      .insertInto('departments')
      .values(toInsert(rec))
      .returningAll()
      .executeTakeFirst();
    if (row === undefined) {
      throw new Error(`department ${rec.id} was not stored`);
    }
    return toRecord(row);
  }

  async update(orgId: string, id: string, patch: DepartmentPatch): Promise<DepartmentRecord> {
    const session = await this.provider.openOrg(orgId);
    try {
      const record = await this.transactions.runInTransaction(orgId, () =>
        this.updateWithin(writeExecutorFor(orgId), session, orgId, id, patch),
      );
      this.deskEvents.emit(orgId, {
        type: 'department',
        department: await this.publicOf(this.readExecutor(orgId, session), orgId, record),
      });
      return record;
    } catch (err) {
      throw mapDepartmentConstraintError(err);
    }
  }

  private async updateWithin(
    executor: OrgExecutor,
    session: OrgSession,
    orgId: string,
    id: string,
    patch: DepartmentPatch,
  ): Promise<DepartmentRecord> {
    const existing = await rowLocked(
      executor
        .selectFrom('departments')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('id', '=', id),
      session,
    ).executeTakeFirst();
    if (existing === undefined) {
      throw new DepartmentNotFoundException(id);
    }
    const merged = applyPatch(toRecord(existing), patch);
    const row = await executor
      .updateTable('departments')
      .set(toInsert(merged))
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst();
    if (row === undefined) {
      throw new DepartmentNotFoundException(id);
    }
    return toRecord(row);
  }

  async delete(orgId: string, id: string): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('departments')
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .execute();
      },
      'department delete',
    );
    this.deskEvents.emit(orgId, { type: 'department-deleted', id });
  }

  private async listWithin(executor: OrgExecutor, orgId: string): Promise<DepartmentRecord[]> {
    const rows = await executor
      .selectFrom('departments')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return rows.map(toRecord);
  }

  private async publicOf(executor: OrgExecutor, orgId: string, record: DepartmentRecord) {
    const memberRows = await executor
      .selectFrom('department_members')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('department_id', '=', record.id)
      .execute();
    const members = memberRows.map(toMemberRecord);
    const actors = await actorsById(
      executor,
      orgId,
      members.map((member) => member.actorId),
    );
    return toDepartmentPublic(record, members, actors);
  }
}

function toRecord(row: Selectable<DepartmentsTable>): DepartmentRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    kind: row.kind as DepartmentKind,
    description: row.description,
    parentId: row.parent_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toMemberRecord(row: Selectable<DepartmentMembersTable>): DepartmentMemberRecord {
  return {
    orgId: row.org_id,
    departmentId: row.department_id,
    actorId: row.actor_id,
    role: row.role as DepartmentMemberRole,
    isPrimary: row.is_primary !== 0,
    joinedAt: row.joined_at,
  };
}

async function actorsById(
  executor: OrgExecutor,
  orgId: string,
  actorIds: readonly string[],
): Promise<Map<string, ActorRecord>> {
  const unique = [...new Set(actorIds)];
  if (unique.length === 0) {
    return new Map();
  }
  const rows = await executor
    .selectFrom('actors')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', 'in', unique)
    .execute();
  return new Map(rows.map((row) => [row.id, toActorRecord(row)]));
}

function toInsert(rec: DepartmentRecord) {
  return {
    id: rec.id,
    org_id: rec.orgId,
    name: rec.name,
    kind: rec.kind,
    description: rec.description,
    parent_id: rec.parentId,
    created_at: rec.createdAt,
    updated_at: rec.updatedAt,
  };
}

function applyPatch(current: DepartmentRecord, patch: DepartmentPatch): DepartmentRecord {
  return {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
}

function mapDepartmentConstraintError(err: unknown): never {
  if (err instanceof DepartmentNotFoundException) {
    throw err;
  }
  if (isUniqueViolation(err)) {
    throw new DepartmentConflictException('department name taken in org');
  }
  if (isDatabaseBusy(err)) {
    throw new DepartmentConflictException('database busy, retry');
  }
  throw err;
}
