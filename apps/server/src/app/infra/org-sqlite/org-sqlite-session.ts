import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import type { BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { Kysely, Transaction } from 'kysely';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { assertSqliteStorage } from '../../domain/persistence/storage-mode.ts';
import {
  AsyncAccessorInsideTransactionException,
  AsyncWorkInsideAccessorException,
  CrossOrgTransactionException,
} from '../../domain/persistence/transaction.error.ts';
import { currentTransactionScope } from '../../domain/persistence/transaction-context.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import {
  acquireOrgMutex,
  activeOrgTransaction,
  registerAccessorHolder,
  requireNoAccessorScope,
  runInAccessorScope,
  transactionExecutorOf,
  unregisterAccessorHolder,
} from '../persistence/transaction/active-org-transaction.ts';
import { configureSqlite, configureSqliteReader } from '../sqlite/configure-sqlite.ts';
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
const handleClosers = new WeakMap<OrgSqliteHandle, (strict: boolean) => void>();
const ensuredOrgPaths = new Set<string>();
const teardownsByLayout = new WeakMap<HostFsLayoutPort, Map<string, Promise<unknown>>>();
const tearingDownByLayout = new WeakMap<HostFsLayoutPort, Set<string>>();
const teardownHooksByLayout = new WeakMap<HostFsLayoutPort, OrgTeardownHook[]>();

function ensureOrgSchemaOnce(sqlite: Database, path: string, orgId: string): void {
  if (ensuredOrgPaths.has(path)) {
    return;
  }
  const exec = (sql: string): void => {
    sqlite.exec(sql);
  };
  const all = (sql: string): { name: string }[] => sqlite.query(sql).all() as { name: string }[];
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
      return;
    }
    void handle.kysely.destroy();
    void kyselyReader?.destroy();
    reader?.close(strict);
    if (strict) {
      Bun.gc(true);
    }
    sqlite.close(strict);
    closed = true;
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
  ensureOrgSchemaOnce(sqlite, path, orgId);
  const handle = createHandle(path, sqlite);
  orgHandles.set(path, handle);
  return handle;
}

export function openOrgSqlite(layout: HostFsLayoutPort, orgId: string): OrgSqliteHandle {
  assertSqliteStorage('The org.db file', orgId);
  activeOrgTransaction(orgId);
  requireNoAccessorScope(orgId);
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

function isThenable(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'then' in value &&
    typeof value.then === 'function'
  );
}

const asyncFunctionPrototype = Object.getPrototypeOf(async () => {});

function isAsyncFunction(value: unknown): boolean {
  return typeof value === 'function' && Object.getPrototypeOf(value) === asyncFunctionPrototype;
}

export async function withOrgSqliteAsync<T>(
  layout: HostFsLayoutPort,
  orgId: string,
  fn: (db: OrgSqliteDb) => T,
): Promise<T> {
  assertSqliteStorage('The org.db file', orgId);
  const ambient = currentTransactionScope();
  if (ambient !== undefined) {
    if (ambient.orgId !== orgId) {
      throw new CrossOrgTransactionException(ambient.orgId, orgId);
    }
    throw new AsyncAccessorInsideTransactionException(orgId);
  }
  requireNoAccessorScope(orgId);
  if (isAsyncFunction(fn)) {
    throw new AsyncWorkInsideAccessorException(orgId);
  }
  const release = await acquireOrgMutex(orgId);
  let result: T;
  try {
    registerAccessorHolder(orgId);
    try {
      result = runInAccessorScope(orgId, () => fn(orgSqliteHandle(layout, orgId).db));
    } finally {
      unregisterAccessorHolder(orgId);
    }
  } finally {
    release();
  }
  if (!isThenable(result)) {
    return result;
  }
  await Promise.resolve(result);
  throw new AsyncWorkInsideAccessorException(orgId);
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
  const pending = teardownsByLayout.get(layout)?.get(orgId);
  if (pending !== undefined) {
    return pending as Promise<T | undefined>;
  }
  const tearingDown = tearingDownByLayout.get(layout) ?? new Set<string>();
  tearingDown.add(orgId);
  tearingDownByLayout.set(layout, tearingDown);
  const run = runOrgTeardown(layout, orgId, work).finally(() => {
    teardownRunsOf(layout).delete(orgId);
    tearingDown.delete(orgId);
  });
  teardownRunsOf(layout).set(orgId, run);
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
  if (handle !== undefined) {
    handleClosers.get(handle)?.(strict);
    orgHandles.delete(path);
  }
  ensuredOrgPaths.delete(path);
  rmSync(`${path}-wal`, { force: true });
  rmSync(`${path}-shm`, { force: true });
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
