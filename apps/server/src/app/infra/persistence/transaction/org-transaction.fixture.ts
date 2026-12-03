import { Database } from 'bun:sqlite';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CompiledQuery,
  type DatabaseConnection,
  type DatabaseIntrospector,
  type Dialect,
  type DialectAdapter,
  Kysely,
  type QueryCompiler,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
} from 'kysely';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import type { StorageMode } from '../../../domain/persistence/storage-mode.ts';
import type { OrgSqliteDb, OrgSqliteHandle } from '../../org-sqlite/org-sqlite-session.ts';
import { invalidateOrgSqliteCache, orgSqliteHandle } from '../../org-sqlite/org-sqlite-session.ts';
import { configureSqlite } from '../../sqlite/configure-sqlite.ts';
import type { OrgSession, SqliteOrgSession } from '../persistence-provider.ts';
import { PersistenceProvider } from '../persistence-provider.ts';
import type { OrgDB } from '../schema/org-db.ts';
import { BunSqliteDriver } from '../sqlite/bun-sqlite-driver.ts';
import { RecordingLogger, sessionProvider } from '../sqlite/persistence-session.fixture.ts';
import { sqliteClient } from '../sqlite/sqlite-client.ts';
import { SqlitePersistenceProvider } from '../sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from './org-transaction.store.ts';

const CREATE_PROBE_SQL = 'CREATE TABLE tx_probe (value TEXT NOT NULL)';

export interface OrgTransactionHarness {
  readonly layout: HostFsLayoutPort;
  readonly provider: SqlitePersistenceProvider;
  readonly store: OrgTransactionStore;
  readonly logger: RecordingLogger;
  readonly sessions: Map<string, SqliteOrgSession>;
  sessionOf(orgId: string): SqliteOrgSession;
  probePath(orgId: string): string;
  dispose(): void;
}

export interface PostgresShapedHarness {
  readonly store: OrgTransactionStore;
  readonly sessions: Map<string, OrgSession>;
  sessionOf(orgId: string): OrgSession;
  handleOf(orgId: string): OrgSqliteHandle;
  probePath(orgId: string): string;
  dispose(): void;
}

export interface Deferred {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
}

export function deferred(): Deferred {
  let resolve = (): void => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

export function directTransactions(): OrgTransactionPort {
  return {
    runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
      return Promise.resolve(work());
    },
    afterCommit(): void {},
  };
}

export async function captureThrown(work: () => unknown): Promise<unknown> {
  try {
    await work();
  } catch (error) {
    return error;
  }
  return undefined;
}

export function captureError(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  return undefined;
}

export function insertRow(db: OrgSqliteDb, value: string): void {
  sqliteClient(db).query('INSERT INTO tx_probe (value) VALUES (?)').run(value);
}

export function countRows(db: OrgSqliteDb): number {
  const row = sqliteClient(db).query('SELECT COUNT(*) AS count FROM tx_probe').get() as {
    count: number;
  };
  return row.count;
}

export function countInFile(path: string): number {
  const sqlite = new Database(path, { readonly: true });
  try {
    const row = sqlite.query('SELECT COUNT(*) AS count FROM tx_probe').get() as { count: number };
    return row.count;
  } finally {
    sqlite.close();
  }
}

export function expectErrorCode(error: unknown, code: string): void {
  if ((error as { readonly errorCode?: string }).errorCode !== code) {
    throw new Error(`expected error code ${code}`);
  }
}

function layoutAt(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

export async function createOrgTransactionHarness(
  orgIds: readonly string[],
): Promise<OrgTransactionHarness> {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-org-transaction-'));
  const layout = layoutAt(home);
  const provider = new SqlitePersistenceProvider(layout);
  const logger = new RecordingLogger();
  const store = new OrgTransactionStore(provider, logger);
  const sessions = new Map<string, SqliteOrgSession>();
  for (const orgId of orgIds) {
    const session = await provider.openOrg(orgId);
    session.sqlite.exec(CREATE_PROBE_SQL);
    sessions.set(orgId, session);
  }
  return {
    layout,
    provider,
    store,
    logger,
    sessions,
    sessionOf(orgId: string): SqliteOrgSession {
      const session = sessions.get(orgId);
      if (session === undefined) {
        throw new Error(`session for ${orgId} is not open`);
      }
      return session;
    },
    probePath(orgId: string): string {
      return layout.orgDbPath(orgId);
    },
    dispose(): void {
      for (const orgId of orgIds) {
        invalidateOrgSqliteCache(layout, orgId);
        sessions.get(orgId)?.sqlite.close();
      }
      sessions.clear();
      rmSync(home, { recursive: true, force: true });
    },
  };
}

export interface ConcurrentPostgresHarness {
  readonly store: OrgTransactionStore;
  probePath(orgId: string): string;
  dispose(): void;
}

class DeferredBeginDriver extends BunSqliteDriver {
  override async beginTransaction(connection: DatabaseConnection): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw('BEGIN'));
  }
}

class DeferredBeginDialect implements Dialect {
  private readonly driver: DeferredBeginDriver;

  constructor(sqlite: Database) {
    configureSqlite(sqlite);
    this.driver = new DeferredBeginDriver(sqlite);
  }

  createDriver(): DeferredBeginDriver {
    return this.driver;
  }

  createQueryCompiler(): QueryCompiler {
    return new SqliteQueryCompiler();
  }

  createAdapter(): DialectAdapter {
    return new SqliteAdapter();
  }

  createIntrospector(db: Kysely<unknown>): DatabaseIntrospector {
    return new SqliteIntrospector(db);
  }
}

class OpeningSessionProvider extends PersistenceProvider {
  readonly dialect: StorageMode = 'postgres';

  constructor(private readonly open: (orgId: string) => Promise<OrgSession>) {
    super();
  }

  override openOrg(orgId: string): Promise<OrgSession> {
    return this.open(orgId);
  }
}

export async function createConcurrentPostgresHarness(
  orgId: string,
): Promise<ConcurrentPostgresHarness> {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-postgres-concurrent-'));
  const layout = layoutAt(home);
  layout.ensureOrgDir(orgId);
  const path = layout.orgDbPath(orgId);
  const bootstrap = new Database(path, { create: true });
  configureSqlite(bootstrap);
  bootstrap.exec(CREATE_PROBE_SQL);
  bootstrap.close();
  const opened: Database[] = [];
  const provider = new OpeningSessionProvider(async (requested) => {
    const sqlite = new Database(path, { create: true });
    const kysely = new Kysely<OrgDB>({ dialect: new DeferredBeginDialect(sqlite) });
    opened.push(sqlite);
    return { orgId: requested, dialect: 'postgres', kysely, kyselyReader: kysely };
  });
  return {
    store: new OrgTransactionStore(provider, new RecordingLogger()),
    probePath(): string {
      return path;
    },
    dispose(): void {
      for (const sqlite of opened.splice(0)) {
        sqlite.close();
      }
      rmSync(home, { recursive: true, force: true });
    },
  };
}

export async function createPostgresShapedHarness(
  orgIds: readonly string[],
): Promise<PostgresShapedHarness> {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-postgres-session-'));
  const layout = layoutAt(home);
  const handles = new Map<string, OrgSqliteHandle>();
  const sessions = new Map<string, OrgSession>();
  for (const orgId of orgIds) {
    const handle = orgSqliteHandle(layout, orgId);
    handle.sqlite.exec(CREATE_PROBE_SQL);
    handles.set(orgId, handle);
    sessions.set(orgId, {
      orgId,
      dialect: 'postgres',
      kysely: handle.kysely,
      kyselyReader: handle.kyselyReader,
    });
  }
  return {
    store: new OrgTransactionStore(sessionProvider(sessions), new RecordingLogger()),
    sessions,
    sessionOf(orgId: string): OrgSession {
      const session = sessions.get(orgId);
      if (session === undefined) {
        throw new Error(`session for ${orgId} is not open`);
      }
      return session;
    },
    handleOf(orgId: string): OrgSqliteHandle {
      const handle = handles.get(orgId);
      if (handle === undefined) {
        throw new Error(`handle for ${orgId} is not open`);
      }
      return handle;
    },
    probePath(orgId: string): string {
      return layout.orgDbPath(orgId);
    },
    dispose(): void {
      for (const orgId of orgIds) {
        invalidateOrgSqliteCache(layout, orgId);
      }
      handles.clear();
      sessions.clear();
      rmSync(home, { recursive: true, force: true });
    },
  };
}
