import type { Database } from 'bun:sqlite';
import { Injectable } from '@harnesys/brix';
import type { RunInTransactionOptions } from '../../../domain/persistence/org-transaction.port.ts';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import {
  AsyncTransactionUnsupportedException,
  CrossOrgTransactionException,
} from '../../../domain/persistence/transaction.error.ts';
import type { TransactionScope } from '../../../domain/persistence/transaction-context.ts';
import {
  createTransactionScope,
  currentTransactionScope,
  exitTransactionScope,
  runInTransactionScope,
} from '../../../domain/persistence/transaction-context.ts';
import type { OrgSession } from '../persistence-provider.ts';
import { PersistenceProvider } from '../persistence-provider.ts';
import {
  claimOrgTransaction,
  registerActiveTransaction,
  releaseOrgTransaction,
  unregisterActiveTransaction,
} from './active-org-transaction.ts';

function isThenable(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'then' in value &&
    typeof value.then === 'function'
  );
}

function rollback(sqlite: Database): void {
  if (sqlite.inTransaction) {
    sqlite.exec('ROLLBACK');
  }
}

@Injectable()
export class OrgTransactionStore extends OrgTransactionPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override async runInTransaction<T>(
    orgId: string,
    work: () => T,
    _options?: RunInTransactionOptions,
  ): Promise<T> {
    const ambient = currentTransactionScope();
    if (ambient !== undefined) {
      return this.runReentrant(orgId, ambient.orgId, work);
    }
    claimOrgTransaction(orgId);
    const scope = createTransactionScope(orgId);
    try {
      const session = await this.provider.openOrg(orgId);
      return this.runScoped(scope, session, orgId, work);
    } finally {
      unregisterActiveTransaction(scope.scopeId);
      releaseOrgTransaction(orgId);
    }
  }

  exit<T>(work: () => T): T {
    return exitTransactionScope(work);
  }

  private runReentrant<T>(orgId: string, ambientOrgId: string, work: () => T): T {
    if (ambientOrgId !== orgId) {
      throw new CrossOrgTransactionException(ambientOrgId, orgId);
    }
    const result = work();
    if (isThenable(result)) {
      throw new AsyncTransactionUnsupportedException(orgId);
    }
    return result;
  }

  private runScoped<T>(
    scope: TransactionScope,
    session: OrgSession,
    orgId: string,
    work: () => T,
  ): T {
    const { sqlite, db } = session;
    sqlite.exec('BEGIN IMMEDIATE');
    registerActiveTransaction(scope, db, sqlite);
    try {
      const result = runInTransactionScope(scope, work);
      if (isThenable(result)) {
        throw new AsyncTransactionUnsupportedException(orgId);
      }
      sqlite.exec('COMMIT');
      return result;
    } catch (error) {
      rollback(sqlite);
      throw error;
    }
  }
}
