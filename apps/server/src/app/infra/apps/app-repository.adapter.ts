import { Injectable } from '@harnesys/brix';
import type { Kysely, Transaction } from 'kysely';
import { AppNotFoundException } from '../../domain/apps/errors.ts';
import { AppRepositoryPort } from '../../domain/apps/ports/app-repository.port.ts';
import type { AppRecord, AppUpdatePatch } from '../../domain/apps/records.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { AppsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import { toApp } from './apps.mappers.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class AppRepositoryAdapter extends AppRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async list(orgId: string): Promise<AppRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('apps')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return rows.map(toApp);
  }

  async listByKind(orgId: string, kind: string): Promise<AppRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('apps')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('kind', '=', kind)
      .execute();
    return rows.map(toApp);
  }

  async findById(orgId: string, appId: string): Promise<AppRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('apps')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', appId)
      .executeTakeFirst();
    return row === undefined ? null : toApp(row);
  }

  async insert(record: AppRecord): Promise<void> {
    const session = await this.provider.openOrg(record.orgId);
    await this.writer(record.orgId, session)
      .insertInto('apps')
      .values({
        id: record.id,
        org_id: record.orgId,
        kind: record.kind,
        label: record.label,
        status: record.status,
        last_error: record.lastError,
        values_json: JSON.stringify(record.values),
        secret_fields_json: JSON.stringify(record.secretFields),
        metadata_json: JSON.stringify(record.metadata),
        verified_at: record.verifiedAt,
        created_at: record.createdAt,
        updated_at: record.updatedAt,
      })
      .execute();
  }

  async update(orgId: string, appId: string, patch: AppUpdatePatch): Promise<AppRecord> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.writer(orgId, session)
      .updateTable('apps')
      .set(updateRow(patch))
      .where('org_id', '=', orgId)
      .where('id', '=', appId)
      .returningAll()
      .executeTakeFirst();
    if (row === undefined) {
      throw new AppNotFoundException(appId);
    }
    return toApp(row);
  }

  async remove(orgId: string, appId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writer(orgId, session)
      .deleteFrom('apps')
      .where('org_id', '=', orgId)
      .where('id', '=', appId)
      .execute();
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writer(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }
}

function updateRow(patch: AppUpdatePatch): Partial<AppsTable> {
  const row: Partial<AppsTable> = { updated_at: patch.updatedAt ?? new Date().toISOString() };
  if (patch.label !== undefined) {
    row.label = patch.label;
  }
  if (patch.status !== undefined) {
    row.status = patch.status;
  }
  if (patch.lastError !== undefined) {
    row.last_error = patch.lastError;
  }
  if (patch.values !== undefined) {
    row.values_json = JSON.stringify(patch.values);
  }
  if (patch.secretFields !== undefined) {
    row.secret_fields_json = JSON.stringify(patch.secretFields);
  }
  if (patch.metadata !== undefined) {
    row.metadata_json = JSON.stringify(patch.metadata);
  }
  if (patch.verifiedAt !== undefined) {
    row.verified_at = patch.verifiedAt;
  }
  return row;
}
