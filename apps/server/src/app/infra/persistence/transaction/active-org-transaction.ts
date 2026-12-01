import {
  ConcurrentOrgTransactionException,
  CrossOrgTransactionException,
  TransactionHandleExpiredException,
} from '../../../domain/persistence/transaction.error.ts';
import type { TransactionScope } from '../../../domain/persistence/transaction-context.ts';
import { currentTransactionScope } from '../../../domain/persistence/transaction-context.ts';
import type { OrgSqliteHandle } from '../../org-sqlite/org-sqlite-session.ts';

interface ActiveTransaction {
  readonly scope: TransactionScope;
  readonly handle: OrgSqliteHandle;
}

const activeByScope = new Map<string, ActiveTransaction>();
const scopeIdByOrg = new Map<string, string>();
const claimedOrgs = new Set<string>();

export function activeOrgTransaction(orgId: string): OrgSqliteHandle | undefined {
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
  if (active === undefined || !active.handle.sqlite.inTransaction) {
    throw new TransactionHandleExpiredException(orgId);
  }
  return active.handle;
}

export function registerActiveTransaction(scope: TransactionScope, handle: OrgSqliteHandle): void {
  activeByScope.set(scope.scopeId, { scope, handle });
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
