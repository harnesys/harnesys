import { Database } from 'bun:sqlite';
import type { BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { Kysely } from 'kysely';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { AsyncTransactionUnsupportedException } from '../../domain/persistence/transaction.error.ts';
import { currentTransactionScope } from '../../domain/persistence/transaction-context.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { activeOrgTransaction } from '../persistence/transaction/active-org-transaction.ts';
import { configureSqlite } from '../sqlite/configure-sqlite.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';
import * as knowledgeSchema from './schema/index.ts';

export const orgSqliteKnowledgeSchema = knowledgeSchema;

export type OrgSqliteDb = BunSQLiteDatabase<typeof knowledgeSchema>;

export interface OrgSqliteHandle {
  sqlite: Database;
  db: OrgSqliteDb;
  kysely: Kysely<OrgDB>;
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
  const handle: OrgSqliteHandle = {
    sqlite,
    db: drizzle(sqlite, { schema: knowledgeSchema }),
    kysely: createBunSqliteKysely<OrgDB>(sqlite),
  };
  orgHandles.set(path, handle);
  return handle;
}

function resolveOrgHandle(layout: HostFsLayoutPort, orgId: string): OrgSqliteHandle {
  return activeOrgTransaction(orgId) ?? orgSqliteHandle(layout, orgId);
}

export function openOrgSqlite(layout: HostFsLayoutPort, orgId: string): OrgSqliteHandle {
  return resolveOrgHandle(layout, orgId);
}

export function withOrgSqlite<T>(
  layout: HostFsLayoutPort,
  orgId: string,
  fn: (db: OrgSqliteDb) => T,
): T {
  return fn(resolveOrgHandle(layout, orgId).db);
}

export function withOrgSqliteAsync<T>(
  layout: HostFsLayoutPort,
  orgId: string,
  fn: (db: OrgSqliteDb) => Promise<T>,
): Promise<T> {
  const db = resolveOrgHandle(layout, orgId).db;
  if (currentTransactionScope()?.orgId === orgId) {
    throw new AsyncTransactionUnsupportedException(orgId);
  }
  return fn(db);
}

export function invalidateOrgSqliteCache(layout: HostFsLayoutPort, orgId: string): void {
  const path = layout.orgDbPath(orgId);
  orgHandles.delete(path);
  ensuredOrgPaths.delete(path);
}
