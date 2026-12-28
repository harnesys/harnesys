import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import type { BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { Kysely, Transaction } from 'kysely';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { assertSqliteStorage } from '../../domain/persistence/storage-mode.ts';
import { loadUserActorSeeds } from '../identity-sqlite/identity-user-actor-seed.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import {
  acquireOrgMutex,
  activeOrgTransaction,
  transactionExecutorOf,
} from '../persistence/transaction/active-org-transaction.ts';
import { configureSqlite, configureSqliteReader } from '../sqlite/configure-sqlite.ts';
import { assertOrgSchemaSupported } from './org-migration-runner.ts';
import { ORG_SQLITE_MIGRATION_VERSIONS, runOrgMigrations } from './org-migrations.ts';
import { migrateApprovalsOrgId } from './org-sql-approvals.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';
import { migrateBoardStatusesOrgId } from './org-sql-issue-migrations.ts';
import { migrateLlmModelsOrgId } from './org-sql-llm.ts';
import { migrateRunPathOrgId } from './org-sql-run-org.ts';
import { migrateRuntimeAuxOrgId } from './org-sql-runtime-aux.ts';
import { migrateSecretsOrgId } from './org-sql-secrets.ts';
import { migrateThreadLogDeletionsOrgId } from './org-sql-thread-log-deletions.ts';
import { migrateThreadMessageQueueOrgId } from './org-sql-thread-message-queue.ts';
import { migrateThreadPeripheralsOrgId } from './org-sql-thread-peripherals.ts';
import { migrateUsageOrgId } from './org-sql-usage.ts';
import * as knowledgeSchema from './schema/index.ts';

export const orgSqliteKnowledgeSchema = knowledgeSchema;

export type OrgSqliteDb = BunSQLiteDatabase<typeof knowledgeSchema>;

export interface OrgSqliteHandle {
  sqlite: Database;
  db: OrgSqliteDb;
  kysely: Kysely<OrgDB>;
  readonly reader: Database;
  readonly kyselyReader: Kysely<OrgDB>;
}

export interface OrgTeardownHook {
  drain?(orgId: string): Promise<void> | void;
  evict?(orgId: string): void;
}

export class OrgTeardownInProgressError extends Error {
  constructor(orgId: string) {
    super(`org ${orgId} database is being torn down`);
  }
}

const orgHandles = new Map<string, OrgSqliteHandle>();
const handleClosers = new WeakMap<OrgSqliteHandle, (strict: boolean) => boolean>();
const ensuredOrgPaths = new Set<string>();
const teardownsByLayout = new WeakMap<HostFsLayoutPort, Map<string, Promise<unknown>>>();
const tearingDownByLayout = new WeakMap<HostFsLayoutPort, Set<string>>();
const teardownHooksByLayout = new WeakMap<HostFsLayoutPort, OrgTeardownHook[]>();

function ensureOrgSchemaOnce(
  sqlite: Database,
  path: string,
  orgId: string,
  layout: HostFsLayoutPort,
): void {
  if (ensuredOrgPaths.has(path)) {
    return;
  }
  const exec = (sql: string): void => {
    sqlite.exec(sql);
  };
  const all = (sql: string): { name: string }[] => sqlite.query(sql).all() as { name: string }[];
  assertOrgSchemaSupported(sqlite, orgId, ORG_SQLITE_MIGRATION_VERSIONS);
  migrateRunPathOrgId(exec, all, orgId);
  migrateLlmModelsOrgId(exec, all, orgId);
  migrateSecretsOrgId(exec, all, orgId);
  migrateApprovalsOrgId(exec, all, orgId);
  migrateThreadLogDeletionsOrgId(exec, all, orgId);
  migrateThreadMessageQueueOrgId(exec, all, orgId);
  migrateThreadPeripheralsOrgId(exec, all, orgId);
  migrateRuntimeAuxOrgId(exec, all, orgId);
  migrateBoardStatusesOrgId(exec, all);
  ensureOrgSchema(exec, all, orgId);
  migrateUsageOrgId(exec, all, orgId);
  runOrgMigrations(sqlite, orgId, loadUserActorSeeds(layout, orgId));
  ensuredOrgPaths.add(path);
}

function createHandle(path: string, sqlite: Database): OrgSqliteHandle {
  let reader: Database | undefined;
  let kyselyReader: Kysely<OrgDB> | undefined;
  let closed = false;
  const handle: OrgSqliteHandle = {
    sqlite,
    db: drizzle(sqlite, { schema: knowledgeSchema }),
    kysely: createBunSqliteKysely<OrgDB>(sqlite),
    get reader() {
      if (reader === undefined) {
        reader = new Database(path, { readonly: true });
        configureSqliteReader(reader);
      }
      return reader;
    },
    get kyselyReader() {
      if (kyselyReader === undefined) {
        kyselyReader = createBunSqliteKysely<OrgDB>(handle.reader);
      }
      return kyselyReader;
    },
  };
  handleClosers.set(handle, (strict) => {
    if (closed) {
      return false;
    }
    void handle.kysely.destroy();
    void kyselyReader?.destroy();
    reader?.close(strict);
    if (strict) {
      Bun.gc(true);
    }
    let checkpointed = false;
    try {
      const row = sqlite.query('PRAGMA wal_checkpoint(TRUNCATE)').get() as {
        busy?: number;
      } | null;
      checkpointed = row !== null && row.busy === 0;
    } catch {
      checkpointed = false;
    }
    sqlite.close(strict);
    closed = true;
    return checkpointed;
  });
  return handle;
}

function isTearingDown(layout: HostFsLayoutPort, orgId: string): boolean {
  return tearingDownByLayout.get(layout)?.has(orgId) === true;
}

export function orgSqliteHandle(layout: HostFsLayoutPort, orgId: string): OrgSqliteHandle {
  assertSqliteStorage('The org.db file', orgId);
  if (isTearingDown(layout, orgId)) {
    throw new OrgTeardownInProgressError(orgId);
  }
  const path = layout.orgDbPath(orgId);
  const cached = orgHandles.get(path);
  if (cached !== undefined) {
    return cached;
  }
  layout.ensureOrgDir(orgId);
  const sqlite = new Database(path, { create: true });
  configureSqlite(sqlite);
  ensureOrgSchemaOnce(sqlite, path, orgId, layout);
  const handle = createHandle(path, sqlite);
  orgHandles.set(path, handle);
  return handle;
}

export function openOrgSqlite(layout: HostFsLayoutPort, orgId: string): OrgSqliteHandle {
  assertSqliteStorage('The org.db file', orgId);
  activeOrgTransaction(orgId);
  return orgSqliteHandle(layout, orgId);
}

export function kyselyExecutorFor(
  orgId: string,
  session: { readonly kyselyReader: Kysely<OrgDB> },
): Kysely<OrgDB> | Transaction<OrgDB> {
  return transactionExecutorOf(orgId) ?? session.kyselyReader;
}

export function withOrgSqlite<T>(
  layout: HostFsLayoutPort,
  orgId: string,
  fn: (db: OrgSqliteDb) => T,
): T {
  assertSqliteStorage('The org.db file', orgId);
  return fn(openOrgSqlite(layout, orgId).db);
}

export function vacuumOrgSqliteInto(
  layout: HostFsLayoutPort,
  orgId: string,
  snapshotPath: string,
): void {
  const statement = `VACUUM INTO '${snapshotPath.replaceAll("'", "''")}'`;
  const handle = orgSqliteHandle(layout, orgId);
  try {
    handle.reader.exec(statement);
    return;
  } catch {
    rmSync(snapshotPath, { force: true });
  }
  const reader = new Database(layout.orgDbPath(orgId), { readonly: true });
  try {
    configureSqliteReader(reader);
    reader.exec(statement);
  } finally {
    reader.close();
  }
}

export function invalidateOrgSqliteCache(layout: HostFsLayoutPort, orgId: string): void {
  closeOrgSqlite(layout, orgId, false);
}

export function registerOrgTeardownHook(layout: HostFsLayoutPort, hook: OrgTeardownHook): void {
  const hooks = teardownHooksByLayout.get(layout) ?? [];
  hooks.push(hook);
  teardownHooksByLayout.set(layout, hooks);
}

export function teardownOrgSqlite(layout: HostFsLayoutPort, orgId: string): Promise<void>;
export function teardownOrgSqlite<T>(
  layout: HostFsLayoutPort,
  orgId: string,
  work: () => T | Promise<T>,
): Promise<T>;
export function teardownOrgSqlite<T>(
  layout: HostFsLayoutPort,
  orgId: string,
  work?: () => T | Promise<T>,
): Promise<T | undefined> {
  const runs = teardownRunsOf(layout);
  const pending = runs.get(orgId);
  if (pending !== undefined && work === undefined) {
    return pending.then(() => undefined);
  }
  const tearingDown = tearingDownByLayout.get(layout) ?? new Set<string>();
  tearingDown.add(orgId);
  tearingDownByLayout.set(layout, tearingDown);
  const start =
    pending === undefined
      ? () => runOrgTeardown(layout, orgId, work)
      : () =>
          pending
            .then(
              () => undefined,
              () => undefined,
            )
            .then(() => runOrgTeardown(layout, orgId, work));
  const run = start().finally(() => {
    if (runs.get(orgId) === run) {
      runs.delete(orgId);
      tearingDown.delete(orgId);
    }
  });
  runs.set(orgId, run);
  return run as Promise<T | undefined>;
}

function teardownRunsOf(layout: HostFsLayoutPort): Map<string, Promise<unknown>> {
  const runs = teardownsByLayout.get(layout) ?? new Map<string, Promise<unknown>>();
  teardownsByLayout.set(layout, runs);
  return runs;
}

function closeOrgSqlite(layout: HostFsLayoutPort, orgId: string, strict: boolean): void {
  const path = layout.orgDbPath(orgId);
  const handle = orgHandles.get(path);
  ensuredOrgPaths.delete(path);
  if (handle === undefined) {
    return;
  }
  const checkpointed = handleClosers.get(handle)?.(strict) === true;
  orgHandles.delete(path);
  if (checkpointed) {
    rmSync(`${path}-wal`, { force: true });
    rmSync(`${path}-shm`, { force: true });
  }
}

async function runOrgTeardown<T>(
  layout: HostFsLayoutPort,
  orgId: string,
  work?: () => T | Promise<T>,
): Promise<T | undefined> {
  const hooks = teardownHooksByLayout.get(layout) ?? [];
  const drained = await Promise.allSettled(hooks.map((hook) => hook.drain?.(orgId)));
  const release = await acquireOrgMutex(orgId);
  const evictErrors: unknown[] = [];
  try {
    closeOrgSqlite(layout, orgId, true);
    for (const hook of hooks) {
      try {
        hook.evict?.(orgId);
      } catch (error) {
        evictErrors.push(error);
      }
    }
  } finally {
    release();
  }
  const failures: unknown[] = [
    ...drained.filter((result) => result.status === 'rejected').map((result) => result.reason),
    ...evictErrors,
  ];
  if (failures.length > 0) {
    throw new AggregateError(failures, `org teardown failed for ${orgId}`);
  }
  return work === undefined ? undefined : work();
}
