import { Injectable } from '@harnesys/brix';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import { TransactionHandleExpiredException } from '../../../domain/persistence/transaction.error.ts';
import {
  createTransactionScope,
  currentTransactionScope,
  runInTransactionScope,
} from '../../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from '../persistence-provider.ts';
import {
  acquireOrgMutex,
  registerActiveTransaction,
  requireNoAccessorScope,
  requireTransactionScope,
  unregisterActiveTransaction,
} from './active-org-transaction.ts';

@Injectable()
export class OrgTransactionStore extends OrgTransactionPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override runInTransaction<T>(orgId: string, work: () => T | Promise<T>): Promise<T> {
    if (currentTransactionScope() !== undefined) {
      try {
        requireTransactionScope(orgId);
      } catch (error) {
        return Promise.reject(error);
      }
      return Promise.resolve(work());
    }
    try {
      requireNoAccessorScope(orgId);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.runOwned(orgId, work);
  }

  private async runOwned<T>(orgId: string, work: () => T | Promise<T>): Promise<T> {
    const release = await acquireOrgMutex(orgId);
    try {
      return await this.executeTransaction(orgId, work);
    } finally {
      release();
    }
  }

  private async executeTransaction<T>(orgId: string, work: () => T | Promise<T>): Promise<T> {
    const session = await this.provider.openOrg(orgId);
    const scope = createTransactionScope(orgId);
    let aliveAfterBody: boolean | undefined;
    try {
      const result = await session.kysely.transaction().execute(async (trx) => {
        registerActiveTransaction(scope, session.sqlite, trx);
        try {
          const value = await runInTransactionScope(scope, work);
          aliveAfterBody = session.sqlite.inTransaction;
          return value;
        } catch (error) {
          if (aliveAfterBody === undefined) {
            aliveAfterBody = session.sqlite.inTransaction;
          }
          throw error;
        }
      });
      return result;
    } catch (error) {
      if (aliveAfterBody === false) {
        throw new TransactionHandleExpiredException(orgId);
      }
      throw error;
    } finally {
      unregisterActiveTransaction(scope.scopeId);
    }
  }
}
