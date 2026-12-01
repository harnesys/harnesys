import { Database } from 'bun:sqlite';
import type { BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { Kysely, Transaction } from 'kysely';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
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
import { ensureOrgSchema } from './org-sql-ensure.ts';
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

const orgHandles = new Map<string, OrgSqliteHandle>();
const ensuredOrgPaths = new Set<string>();

function ensureOrgSchemaOnce(sqlite: Database, path: string): void {
  if (ensuredOrgPaths.has(path)) {
    return;
  }
  ensureOrgSchema(
    (sql) => {
      sqlite.exec(sql);
    },
    (sql) => sqlite.query(sql).all() as { name: string }[],
  );
  ensuredOrgPaths.add(path);
}

function createHandle(path: string, sqlite: Database): OrgSqliteHandle {
  let reader: Database | undefined;
  let kyselyReader: Kysely<OrgDB> | undefined;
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
  return handle;
}

export function orgSqliteHandle(layout: HostFsLayoutPort, orgId: string): OrgSqliteHandle {
  const path = layout.orgDbPath(orgId);
  const cached = orgHandles.get(path);
  if (cached !== undefined) {
    return cached;
  }
  layout.ensureOrgDir(orgId);
  const sqlite = new Database(path, { create: true });
  configureSqlite(sqlite);
  ensureOrgSchemaOnce(sqlite, path);
  const handle = createHandle(path, sqlite);
  orgHandles.set(path, handle);
  return handle;
}

export function openOrgSqlite(layout: HostFsLayoutPort, orgId: string): OrgSqliteHandle {
  activeOrgTransaction(orgId);
  requireNoAccessorScope(orgId);
  return orgSqliteHandle(layout, orgId);
}

export function kyselyExecutorFor(
  orgId: string,
  handle: OrgSqliteHandle,
): Kysely<OrgDB> | Transaction<OrgDB> {
  return transactionExecutorOf(orgId) ?? handle.kyselyReader;
}

export function withOrgSqlite<T>(
  layout: HostFsLayoutPort,
  orgId: string,
  fn: (db: OrgSqliteDb) => T,
): T {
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
  const path = layout.orgDbPath(orgId);
  orgHandles.delete(path);
  ensuredOrgPaths.delete(path);
}
