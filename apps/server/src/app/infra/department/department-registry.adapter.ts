import { Injectable } from '@harnesys/brix';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { toDepartmentPublic } from '../../application/departments/department.helpers.ts';
import {
  DepartmentConflictException,
  DepartmentNotFoundException,
} from '../../domain/department/department.error.ts';
import type { DepartmentPatch, DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { DeskEventsPort } from '../../domain/desk/desk-events.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { StorageMode } from '../../domain/persistence/storage-mode.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';
import type { DepartmentsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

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

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }

  async list(orgId: string): Promise<DepartmentRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('departments')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return rows.map(toRecord);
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
      const row = await this.writeExecutor(rec.orgId, session)
        .insertInto('departments')
        .values(toInsert(rec))
        .returningAll()
        .executeTakeFirst();
      if (row === undefined) {
        throw new Error(`department ${rec.id} was not stored`);
      }
      const record = toRecord(row);
      this.deskEvents.emit(rec.orgId, {
        type: 'department',
        department: toDepartmentPublic(record),
      });
      return record;
    } catch (err) {
      throw mapDepartmentConstraintError(err);
    }
  }

  async update(orgId: string, id: string, patch: DepartmentPatch): Promise<DepartmentRecord> {
    const session = await this.provider.openOrg(orgId);
    try {
      const record = await this.transactions.runInTransaction(orgId, () =>
        this.updateWithin(
          transactionExecutorOf(orgId) ?? session.kysely,
          session.dialect,
          orgId,
          id,
          patch,
        ),
      );
      this.deskEvents.emit(orgId, { type: 'department', department: toDepartmentPublic(record) });
      return record;
    } catch (err) {
      throw mapDepartmentConstraintError(err);
    }
  }

  private async updateWithin(
    executor: OrgExecutor,
    dialect: StorageMode,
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
      dialect,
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
    const session = await this.provider.openOrg(orgId);
    await this.writeExecutor(orgId, session)
      .deleteFrom('departments')
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .execute();
    this.deskEvents.emit(orgId, { type: 'department-deleted', id });
  }
}

function toRecord(row: Selectable<DepartmentsTable>): DepartmentRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    parentId: row.parent_id,
    leadAgentId: row.lead_agent_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toInsert(rec: DepartmentRecord) {
  return {
    id: rec.id,
    org_id: rec.orgId,
    name: rec.name,
    parent_id: rec.parentId,
    lead_agent_id: rec.leadAgentId,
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
  if (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 'SQLITE_BUSY'
  ) {
    throw new DepartmentConflictException('database busy, retry');
  }
  throw err;
}
