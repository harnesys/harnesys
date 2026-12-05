import { Injectable } from '@harnesys/brix';
import type { BrowserCredentialStatus } from '@harnesys/contracts';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { BrowserCredentialValidationException } from '../../domain/browser/browser-credential.error.ts';
import {
  type BrowserCredentialRecord,
  BrowserCredentialRepositoryPort,
  type BrowserCredentialUpsert,
} from '../../domain/browser/credential-repository.port.ts';
import { isLockedOut, nextLockoutState } from '../../domain/browser/lockout.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { BROWSER_LOGIN_PREFIX } from '../../domain/secret/vault-keys.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';
import type { BrowserCredentialsTable, OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class BrowserCredentialRepositoryAdapter extends BrowserCredentialRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly secrets: SecretStorePort,
  ) {
    super();
  }

  async list(orgId: string): Promise<BrowserCredentialRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('browser_credentials')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return rows.map((row) => toRecord(row));
  }

  async get(orgId: string, id: string): Promise<BrowserCredentialRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('browser_credentials')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row === undefined ? null : toRecord(row);
  }

  async put(
    orgId: string,
    id: string,
    data: BrowserCredentialUpsert,
  ): Promise<BrowserCredentialRecord> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        return await this.putWithin(writeExecutorFor(orgId), orgId, id, data);
      },
      'browser credential put',
    );
  }

  private async putWithin(
    writer: OrgExecutor,
    orgId: string,
    id: string,
    data: BrowserCredentialUpsert,
  ): Promise<BrowserCredentialRecord> {
    const existing = await writer
      .selectFrom('browser_credentials')
      .select('id')
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    const clash = await writer
      .selectFrom('browser_credentials')
      .select('id')
      .where('org_id', '=', orgId)
      .where('name', '=', data.name)
      .where('id', '!=', id)
      .executeTakeFirst();
    if (clash !== undefined) {
      throw new BrowserCredentialValidationException(
        `name "${data.name}" is already used by another website login`,
      );
    }
    const now = new Date().toISOString();
    try {
      if (existing !== undefined) {
        const row = await writer
          .updateTable('browser_credentials')
          .set({ ...toUpdate(data), updated_at: now })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw missingRow(id);
        }
        return toRecord(row);
      }
      const row = await writer
        .insertInto('browser_credentials')
        .values({
          id,
          org_id: orgId,
          ...toUpdate(data),
          status: 'unverified',
          failure_count: 0,
          locked_until: null,
          last_login_at: null,
          created_at: now,
          updated_at: now,
        })
        .returningAll()
        .executeTakeFirst();
      if (row === undefined) {
        throw missingRow(id);
      }
      return toRecord(row);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new BrowserCredentialValidationException(
          `name "${data.name}" is already used by another website login`,
        );
      }
      throw error;
    }
  }

  async delete(orgId: string, id: string): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('browser_credentials')
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .execute();
      },
      'browser credential delete',
    );
    await this.secrets.delete(orgId, `${BROWSER_LOGIN_PREFIX}${id}`);
  }

  async recordResult(orgId: string, id: string, ok: boolean): Promise<BrowserCredentialRecord> {
    return this.transactions.runInTransaction(orgId, async () => {
      const session = await this.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      const current = await rowLocked(
        executor
          .selectFrom('browser_credentials')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('id', '=', id),
        session,
      ).executeTakeFirst();
      if (current === undefined) {
        throw missingRow(id);
      }
      const now = new Date().toISOString();
      const next = ok
        ? {
            status: 'ok',
            failure_count: 0,
            locked_until: null,
            last_login_at: now,
            updated_at: now,
          }
        : (() => {
            const lockout = nextLockoutState(current.failure_count, Date.now());
            const stillLocked = isLockedOut({ lockedUntil: lockout.lockedUntil }, Date.now());
            return {
              status: stillLocked ? 'locked' : 'failing',
              failure_count: lockout.failureCount,
              locked_until: lockout.lockedUntil,
              updated_at: now,
            };
          })();
      const row = await executor
        .updateTable('browser_credentials')
        .set(next)
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirst();
      if (row === undefined) {
        throw missingRow(id);
      }
      return toRecord(row);
    });
  }

  async resetStatus(orgId: string, id: string): Promise<BrowserCredentialRecord> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('browser_credentials')
          .set({
            status: 'unverified',
            failure_count: 0,
            locked_until: null,
            updated_at: new Date().toISOString(),
          })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw missingRow(id);
        }
        return toRecord(row);
      },
      'browser credential status reset',
    );
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function toUpdate(
  data: BrowserCredentialUpsert,
): Omit<
  BrowserCredentialsTable,
  | 'id'
  | 'org_id'
  | 'status'
  | 'failure_count'
  | 'locked_until'
  | 'last_login_at'
  | 'created_at'
  | 'updated_at'
> {
  return {
    name: data.name,
    login_url: data.loginUrl,
    username: data.username,
    username_selector: data.usernameSelector,
    password_selector: data.passwordSelector,
    submit_selector: data.submitSelector,
    pre_login_selector: data.preLoginSelector,
    success_url_path_prefix: data.successUrlPathPrefix,
    success_cookie_name: data.successCookieName,
    success_selector: data.successSelector,
    challenge_code_selector: data.challengeCodeSelector,
    challenge_submit_selector: data.challengeSubmitSelector,
    egress_hosts: JSON.stringify(data.egressHosts),
  };
}

function missingRow(id: string): BrowserCredentialValidationException {
  return new BrowserCredentialValidationException(`browser credential row missing: ${id}`);
}

function toRecord(row: Selectable<BrowserCredentialsTable>): BrowserCredentialRecord {
  let hosts: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.egress_hosts);
    if (Array.isArray(parsed)) {
      hosts = parsed.filter((entry): entry is string => typeof entry === 'string');
    }
  } catch {
    hosts = [];
  }
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    loginUrl: row.login_url,
    username: row.username,
    usernameSelector: row.username_selector,
    passwordSelector: row.password_selector,
    submitSelector: row.submit_selector,
    preLoginSelector: row.pre_login_selector,
    successUrlPathPrefix: row.success_url_path_prefix,
    successCookieName: row.success_cookie_name,
    successSelector: row.success_selector,
    challengeCodeSelector: row.challenge_code_selector,
    challengeSubmitSelector: row.challenge_submit_selector,
    egressHosts: hosts,
    status: row.status as BrowserCredentialStatus,
    failureCount: row.failure_count,
    lockedUntil: row.locked_until,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
