import { AsyncLocalStorage } from 'node:async_hooks';
import type { OrgTransactionPort } from './org-transaction.port.ts';
import {
  MissingTransactionPortException,
  TransactionPortReboundException,
} from './transaction.error.ts';

export interface TransactionScope {
  readonly orgId: string;
  readonly scopeId: string;
  readonly label?: string;
}

const storage = new AsyncLocalStorage<TransactionScope>();
let boundPort: OrgTransactionPort | undefined;

export function createTransactionScope(orgId: string, label?: string): TransactionScope {
  return {
    orgId,
    scopeId: crypto.randomUUID(),
    ...(label === undefined ? {} : { label }),
  };
}

export function currentTransactionScope(): TransactionScope | undefined {
  return storage.getStore();
}

export function runInTransactionScope<T>(scope: TransactionScope, work: () => T): T {
  return storage.run(scope, work);
}

export function exitTransactionScope<T>(work: () => T): T {
  return storage.exit(work);
}

export function bindOrgTransactions(port: OrgTransactionPort): void {
  if (boundPort === port) {
    return;
  }
  if (boundPort !== undefined) {
    throw new TransactionPortReboundException();
  }
  boundPort = port;
}

export function unbindOrgTransactions(port?: OrgTransactionPort): boolean {
  if (port !== undefined && boundPort !== port) {
    return false;
  }
  const wasBound = boundPort !== undefined;
  boundPort = undefined;
  return wasBound;
}

export function orgTransactions(): OrgTransactionPort {
  if (!boundPort) {
    throw new MissingTransactionPortException();
  }
  return boundPort;
}
