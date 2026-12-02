import { Database } from 'bun:sqlite';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { sqliteClient } from '../../knowledge/sqlite-client.ts';
import type { OrgSqliteDb, OrgSqliteHandle } from '../../org-sqlite/org-sqlite-session.ts';
import { invalidateOrgSqliteCache, orgSqliteHandle } from '../../org-sqlite/org-sqlite-session.ts';
import type { OrgSession, SqliteOrgSession } from '../persistence-provider.ts';
import { RecordingLogger, sessionProvider } from '../sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from './org-transaction.store.ts';

const CREATE_PROBE_SQL = 'CREATE TABLE tx_probe (value TEXT NOT NULL)';

export interface OrgTransactionHarness {
  readonly layout: HostFsLayoutPort;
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
