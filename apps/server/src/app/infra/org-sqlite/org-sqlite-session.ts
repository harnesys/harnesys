import { Database } from 'bun:sqlite';
import type { BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { activeOrgTransactionDb } from '../persistence/transaction/active-org-transaction.ts';
import { configureSqlite } from '../sqlite/configure-sqlite.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';
import * as knowledgeSchema from './schema/index.ts';

export const orgSqliteKnowledgeSchema = knowledgeSchema;

export type OrgSqliteDb = BunSQLiteDatabase<typeof knowledgeSchema>;

export interface OrgSqliteHandle {
  sqlite: Database;
  db: OrgSqliteDb;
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

function orgSqliteHandle(layout: HostFsLayoutPort, orgId: string): OrgSqliteHandle {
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
  };
  orgHandles.set(path, handle);
  return handle;
}

export function openOrgSqlite(layout: HostFsLayoutPort, orgId: string): OrgSqliteHandle {
  return orgSqliteHandle(layout, orgId);
}

function resolveOrgDb(layout: HostFsLayoutPort, orgId: string): OrgSqliteDb {
  const transactionDb = activeOrgTransactionDb(orgId);
  if (transactionDb !== undefined) {
    return transactionDb;
  }
  return orgSqliteHandle(layout, orgId).db;
}

export function withOrgSqlite<T>(
  layout: HostFsLayoutPort,
  orgId: string,
  fn: (db: OrgSqliteDb) => T,
): T {
  return fn(resolveOrgDb(layout, orgId));
}

export async function withOrgSqliteAsync<T>(
  layout: HostFsLayoutPort,
  orgId: string,
  fn: (db: OrgSqliteDb) => Promise<T>,
): Promise<T> {
  return await fn(resolveOrgDb(layout, orgId));
}

export function invalidateOrgSqliteCache(layout: HostFsLayoutPort, orgId: string): void {
  const path = layout.orgDbPath(orgId);
  orgHandles.delete(path);
  ensuredOrgPaths.delete(path);
}

export function closeOrgSqliteHandles(): void {
  for (const handle of orgHandles.values()) {
    handle.sqlite.close();
  }
  orgHandles.clear();
  ensuredOrgPaths.clear();
}
