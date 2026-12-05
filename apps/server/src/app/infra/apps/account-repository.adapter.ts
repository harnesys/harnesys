import { Injectable } from '@harnesys/brix';
import type { Kysely, Transaction } from 'kysely';
import { AccountNotFoundException } from '../../domain/apps/errors.ts';
import {
  type AccountIdentity,
  AccountRepositoryPort,
} from '../../domain/apps/ports/account-repository.port.ts';
import type { AccountRecord, AccountUpdatePatch } from '../../domain/apps/records.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { AppAccountsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { toAccount } from './apps.mappers.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class AccountRepositoryAdapter extends AccountRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async list(orgId: string): Promise<AccountRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('app_accounts')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return rows.map(toAccount);
  }

  async listByKind(orgId: string, kind: string): Promise<AccountRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('app_accounts')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('kind', '=', kind)
      .execute();
    return rows.map(toAccount);
  }

  async listByApp(orgId: string, appId: string): Promise<AccountRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('app_accounts')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('app_id', '=', appId)
      .execute();
    return rows.map(toAccount);
  }

  async findById(orgId: string, accountId: string): Promise<AccountRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('app_accounts')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', accountId)
      .executeTakeFirst();
    return row === undefined ? null : toAccount(row);
  }

  async findByIdentity(orgId: string, identity: AccountIdentity): Promise<AccountRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('app_accounts')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('kind', '=', identity.kind)
      .where('external_account_id', '=', identity.externalAccountId)
      .where('partition', '=', identity.partition)
      .executeTakeFirst();
    return row === undefined ? null : toAccount(row);
  }

  async insert(record: AccountRecord): Promise<void> {
    await orgTransactions().runInTransaction(
      record.orgId,
      async () => {
        await this.provider.openOrg(record.orgId);
        await writeExecutorFor(record.orgId)
          .insertInto('app_accounts')
          .values({
            id: record.id,
            org_id: record.orgId,
            app_id: record.appId,
            kind: record.kind,
            external_account_id: record.externalAccountId,
            partition: record.partition,
            label: record.label,
            status: record.status,
            last_error: record.lastError,
            scopes_json: JSON.stringify(record.scopes),
            expires_at: record.expiresAt,
            config_json: JSON.stringify(record.config),
            secret_fields_json: JSON.stringify(record.secretFields),
            metadata_json: JSON.stringify(record.metadata),
            verified_at: record.verifiedAt,
            created_at: record.createdAt,
            updated_at: record.updatedAt,
          })
          .execute();
      },
      'account insert',
    );
  }

  async update(
    orgId: string,
    accountId: string,
    patch: AccountUpdatePatch,
  ): Promise<AccountRecord> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('app_accounts')
          .set(updateRow(patch))
          .where('org_id', '=', orgId)
          .where('id', '=', accountId)
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new AccountNotFoundException(accountId);
        }
        return toAccount(row);
      },
      'account update',
    );
  }

  async remove(orgId: string, accountId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('app_accounts')
          .where('org_id', '=', orgId)
          .where('id', '=', accountId)
          .execute();
      },
      'account remove',
    );
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function updateRow(patch: AccountUpdatePatch): Partial<AppAccountsTable> {
  const row: Partial<AppAccountsTable> = {
    updated_at: patch.updatedAt ?? new Date().toISOString(),
  };
  if (patch.appId !== undefined) {
    row.app_id = patch.appId;
  }
  if (patch.label !== undefined) {
    row.label = patch.label;
  }
  if (patch.status !== undefined) {
    row.status = patch.status;
  }
  if (patch.lastError !== undefined) {
    row.last_error = patch.lastError;
  }
  if (patch.scopes !== undefined) {
    row.scopes_json = JSON.stringify(patch.scopes);
  }
  if (patch.expiresAt !== undefined) {
    row.expires_at = patch.expiresAt;
  }
  if (patch.config !== undefined) {
    row.config_json = JSON.stringify(patch.config);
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
