import type { Database } from 'bun:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Transaction } from 'kysely';
import type { StorageMode } from '../../../domain/persistence/storage-mode.ts';
import {
  ConcurrentOrgTransactionException,
  CrossOrgTransactionException,
  TransactionHandleExpiredException,
  TransactionInsideAccessorException,
} from '../../../domain/persistence/transaction.error.ts';
import type { TransactionScope } from '../../../domain/persistence/transaction-context.ts';
import { currentTransactionScope } from '../../../domain/persistence/transaction-context.ts';
import type { OrgDB } from '../schema/org-db.ts';

export interface ActiveOrgTransaction {
  readonly orgId: string;
  readonly sqlite?: Database;
  readonly trx: Transaction<OrgDB>;
}

interface AccessorScope {
  readonly orgId: string;
}

interface MutexGate {
  readonly promise: Promise<void>;
  readonly open: () => void;
}

interface OrgMutexState {
  tail: Promise<void>;
  waiters: number;
}

const activeByScope = new Map<string, ActiveOrgTransaction>();
const scopeIdByOrg = new Map<string, string>();
const orgMutexes = new Map<string, OrgMutexState>();
const accessorStorage = new AsyncLocalStorage<AccessorScope>();
const accessorHolders = new Set<string>();

function requireActive(scope: TransactionScope, orgId: string): ActiveOrgTransaction {
  const active = activeByScope.get(scope.scopeId);
  if (active === undefined || active.sqlite?.inTransaction === false) {
    throw new TransactionHandleExpiredException(orgId);
  }
  return active;
}

export function activeOrgTransaction(orgId: string): ActiveOrgTransaction | undefined {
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
  return requireActive(scope, orgId);
}

export function requireTransactionScope(orgId: string): TransactionScope {
  const scope = currentTransactionScope();
  if (scope === undefined) {
    throw new TransactionHandleExpiredException(orgId);
  }
  if (scope.orgId !== orgId) {
    throw new CrossOrgTransactionException(scope.orgId, orgId);
  }
  requireActive(scope, orgId);
  return scope;
}

export function runInAccessorScope<T>(orgId: string, work: () => T): T {
  return accessorStorage.run({ orgId }, work);
}

export function requireNoAccessorScope(orgId: string): void {
  if (accessorStorage.getStore()?.orgId === orgId || accessorHolders.has(orgId)) {
    throw new TransactionInsideAccessorException(orgId);
  }
}

export function registerAccessorHolder(orgId: string): void {
  accessorHolders.add(orgId);
}

export function unregisterAccessorHolder(orgId: string): void {
  accessorHolders.delete(orgId);
}

export function transactionExecutorOf(orgId: string): Transaction<OrgDB> | undefined {
  const scope = currentTransactionScope();
  if (scope === undefined) {
    return undefined;
  }
  if (scope.orgId !== orgId) {
    throw new CrossOrgTransactionException(scope.orgId, orgId);
  }
  return requireActive(scope, orgId).trx;
}

export function registerActiveTransaction(
  scope: TransactionScope,
  dialect: StorageMode,
  sqlite: Database | undefined,
  trx: Transaction<OrgDB>,
): void {
  activeByScope.set(scope.scopeId, { orgId: scope.orgId, sqlite, trx });
  if (dialect === 'sqlite') {
    scopeIdByOrg.set(scope.orgId, scope.scopeId);
  }
}

export function unregisterActiveTransaction(scopeId: string): void {
  const active = activeByScope.get(scopeId);
  if (active === undefined) {
    return;
  }
  activeByScope.delete(scopeId);
  if (scopeIdByOrg.get(active.orgId) === scopeId) {
    scopeIdByOrg.delete(active.orgId);
  }
}

function createGate(): MutexGate {
  let open = (): void => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

export function acquireOrgMutex(orgId: string): Promise<() => void> {
  const state = orgMutexes.get(orgId) ?? { tail: Promise.resolve(), waiters: 0 };
  orgMutexes.set(orgId, state);
  state.waiters += 1;
  const previous = state.tail;
  const gate = createGate();
  state.tail = previous.then(
    () => gate.promise,
    () => gate.promise,
  );
  const release = (): void => {
    gate.open();
    state.waiters -= 1;
    if (state.waiters === 0 && orgMutexes.get(orgId) === state) {
      orgMutexes.delete(orgId);
    }
  };
  return previous.then(
    () => release,
    () => release,
  );
}
