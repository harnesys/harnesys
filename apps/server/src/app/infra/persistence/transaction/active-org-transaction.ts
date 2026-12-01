import type { Database } from 'bun:sqlite';
import {
  ConcurrentOrgTransactionException,
  CrossOrgTransactionException,
  TransactionHandleExpiredException,
} from '../../../domain/persistence/transaction.error.ts';
import type { TransactionScope } from '../../../domain/persistence/transaction-context.ts';
import { currentTransactionScope } from '../../../domain/persistence/transaction-context.ts';
import type { OrgSqliteDb } from '../../org-sqlite/org-sqlite-session.ts';

interface ActiveTransaction {
  readonly scope: TransactionScope;
  readonly db: OrgSqliteDb;
  readonly sqlite: Database;
}

const activeByScope = new Map<string, ActiveTransaction>();
const scopeIdByOrg = new Map<string, string>();
const claimedOrgs = new Set<string>();

export function activeOrgTransactionDb(orgId: string): OrgSqliteDb | undefined {
  const scope = currentTransactionScope();
  if (scope === undefined) {
    if (scopeIdByOrg.has(orgId)) {
      throw new ConcurrentOrgTransactionException(orgId);
    }
    return undefined;
  }
  if (scope.orgId !== orgId) {
    throw new CrossOrgTransactionException(scope.orgId, orgId);
  }
  const active = activeByScope.get(scope.scopeId);
  if (active === undefined || !active.sqlite.inTransaction) {
    throw new TransactionHandleExpiredException(orgId);
  }
  return active.db;
}

export function registerActiveTransaction(
  scope: TransactionScope,
  db: OrgSqliteDb,
  sqlite: Database,
): void {
  activeByScope.set(scope.scopeId, { scope, db, sqlite });
  scopeIdByOrg.set(scope.orgId, scope.scopeId);
}

export function unregisterActiveTransaction(scopeId: string): void {
  const active = activeByScope.get(scopeId);
  if (active === undefined) {
    return;
  }
  if (scopeIdByOrg.get(active.scope.orgId) === scopeId) {
    scopeIdByOrg.delete(active.scope.orgId);
  }
  activeByScope.delete(scopeId);
}

export function claimOrgTransaction(orgId: string): void {
  if (claimedOrgs.has(orgId)) {
    throw new ConcurrentOrgTransactionException(orgId);
  }
  claimedOrgs.add(orgId);
}

export function releaseOrgTransaction(orgId: string): void {
  claimedOrgs.delete(orgId);
}
