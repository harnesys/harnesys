import type { Database } from 'bun:sqlite';
import { Logger } from '@harnesys/brix';
import type { Kysely } from 'kysely';
import type { StorageMode } from '../../../domain/persistence/storage-mode.ts';
import type { OrgSqliteHandle } from '../../org-sqlite/org-sqlite-session.ts';
import type { OrgSession, SqliteOrgSession } from '../persistence-provider.ts';
import { PersistenceProvider } from '../persistence-provider.ts';
import type { OrgDB } from '../schema/org-db.ts';
import { OrgTransactionStore } from '../transaction/org-transaction.store.ts';
import { createBunSqliteKysely } from './bun-sqlite-dialect.ts';

export class RecordingLogger extends Logger {
  readonly errors: Array<{ obj: object; msg: string }> = [];

  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(obj: object, msg: string): void {
    this.errors.push({ obj, msg });
  }
}

class SessionMapProvider extends PersistenceProvider {
  readonly dialect: StorageMode;

  constructor(private readonly sessions: ReadonlyMap<string, OrgSession>) {
    super();
    const first = sessions.values().next().value;
    if (first === undefined) {
      throw new Error('session provider needs at least one session');
    }
    this.dialect = first.dialect;
  }

  async openOrg(orgId: string): Promise<OrgSession> {
    const session = this.sessions.get(orgId);
    if (session === undefined) {
      throw new Error(`no open session for ${orgId}`);
    }
    return session;
  }
}

export function sessionProvider(sessions: ReadonlyMap<string, OrgSession>): PersistenceProvider {
  return new SessionMapProvider(sessions);
}

export function transactionStoreOf(
  session: OrgSession,
  logger: Logger = new RecordingLogger(),
): OrgTransactionStore {
  return new OrgTransactionStore(sessionProvider(new Map([[session.orgId, session]])), logger);
}

export function sessionOfOrg(handle: OrgSqliteHandle, orgId: string): SqliteOrgSession {
  return {
    orgId,
    dialect: 'sqlite',
    db: handle.db,
    sqlite: handle.sqlite,
    kysely: handle.kysely,
    kyselyReader: handle.kyselyReader,
  };
}

export function handleOf(session: SqliteOrgSession): OrgSqliteHandle {
  return {
    sqlite: session.sqlite,
    db: session.db,
    kysely: session.kysely,
    reader: session.sqlite,
    kyselyReader: session.kyselyReader,
  };
}

class FixedSqliteProvider extends PersistenceProvider {
  readonly dialect = 'sqlite';
  private readonly kysely: Kysely<OrgDB>;

  constructor(private readonly sqlite: Database) {
    super();
    this.kysely = createBunSqliteKysely<OrgDB>(sqlite);
  }

  override openOrg(orgId: string): Promise<OrgSession> {
    return Promise.resolve({
      orgId,
      dialect: 'sqlite',
      kysely: this.kysely,
      kyselyReader: this.kysely,
      sqlite: this.sqlite,
    });
  }
}

export function inMemorySqliteProvider(sqlite: Database): PersistenceProvider {
  return new FixedSqliteProvider(sqlite);
}
