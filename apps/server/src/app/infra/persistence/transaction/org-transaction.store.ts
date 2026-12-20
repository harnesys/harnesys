import { Inject, Injectable, Logger, type ModuleDestroyHook } from '@harnesys/brix';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import {
  DatabaseBusyException,
  TransactionHandleExpiredException,
} from '../../../domain/persistence/transaction.error.ts';
import {
  createTransactionScope,
  currentTransactionScope,
  runInTransactionScope,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import { isDatabaseBusy } from '../db-constraint.ts';
import { PersistenceProvider } from '../persistence-provider.ts';
import {
  acquireOrgMutex,
  registerActiveTransaction,
  requireTransactionScope,
  unregisterActiveTransaction,
} from './active-org-transaction.ts';

type AfterCommitCallback = () => void | Promise<void>;

interface TransactionOutcome<T> {
  readonly result: T;
  readonly afterCommit: AfterCommitCallback[];
}

@Injectable()
export class OrgTransactionStore extends OrgTransactionPort implements ModuleDestroyHook {
  private readonly afterCommitByScope = new Map<string, AfterCommitCallback[]>();
  private readonly logger: Logger;

  constructor(
    private readonly provider: PersistenceProvider,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('org-transaction');
  }

  onModuleDestroy(): void {
    unbindOrgTransactions(this);
  }

  override runInTransaction<T>(
    orgId: string,
    work: () => T | Promise<T>,
    label?: string,
  ): Promise<T> {
    if (currentTransactionScope() !== undefined) {
      try {
        requireTransactionScope(orgId);
      } catch (error) {
        return Promise.reject(error);
      }
      return Promise.resolve(work());
    }
    return this.runOwned(orgId, work, label);
  }

  override afterCommit(orgId: string, work: AfterCommitCallback): void {
    const scope = currentTransactionScope();
    if (scope === undefined) {
      throw new TransactionHandleExpiredException(orgId);
    }
    requireTransactionScope(orgId);
    const pending = this.afterCommitByScope.get(scope.scopeId) ?? [];
    pending.push(work);
    this.afterCommitByScope.set(scope.scopeId, pending);
  }

  private async runOwned<T>(orgId: string, work: () => T | Promise<T>, label?: string): Promise<T> {
    if (this.provider.dialect === 'postgres') {
      const outcome = await this.executeTransaction(orgId, work, label);
      this.dispatchAfterCommit(orgId, outcome.afterCommit);
      return outcome.result;
    }
    const release = await acquireOrgMutex(orgId);
    const outcome = await this.executeTransaction(orgId, work, label).finally(release);
    this.dispatchAfterCommit(orgId, outcome.afterCommit);
    return outcome.result;
  }

  private async executeTransaction<T>(
    orgId: string,
    work: () => T | Promise<T>,
    label?: string,
  ): Promise<TransactionOutcome<T>> {
    const session = await this.provider.openOrg(orgId);
    const scope = createTransactionScope(orgId, label);
    let aliveAfterBody: boolean | undefined;
    try {
      const result = await session.kysely.transaction().execute(async (trx) => {
        registerActiveTransaction(scope, session.dialect, session.sqlite, trx);
        try {
          const value = await runInTransactionScope(scope, work);
          aliveAfterBody = session.sqlite?.inTransaction;
          return value;
        } catch (error) {
          if (aliveAfterBody === undefined) {
            aliveAfterBody = session.sqlite?.inTransaction;
          }
          throw error;
        }
      });
      return { result, afterCommit: this.takeAfterCommit(scope.scopeId) };
    } catch (error) {
      if (aliveAfterBody === false) {
        throw new TransactionHandleExpiredException(orgId);
      }
      if (isDatabaseBusy(error)) {
        throw new DatabaseBusyException(orgId);
      }
      throw error;
    } finally {
      this.afterCommitByScope.delete(scope.scopeId);
      unregisterActiveTransaction(scope.scopeId);
    }
  }

  private takeAfterCommit(scopeId: string): AfterCommitCallback[] {
    const pending = this.afterCommitByScope.get(scopeId) ?? [];
    this.afterCommitByScope.delete(scopeId);
    return pending;
  }

  private dispatchAfterCommit(orgId: string, pending: AfterCommitCallback[]): void {
    for (const work of pending) {
      this.runAfterCommitCallback(orgId, work);
    }
  }

  private runAfterCommitCallback(orgId: string, work: AfterCommitCallback): void {
    try {
      const result = work();
      if (result !== undefined) {
        void Promise.resolve(result).catch((error: unknown) => {
          this.reportAfterCommitError(orgId, error);
        });
      }
    } catch (error) {
      this.reportAfterCommitError(orgId, error);
    }
  }

  private reportAfterCommitError(orgId: string, error: unknown): void {
    this.logger.error(
      {
        orgId,
        error: error instanceof Error ? error.message : String(error),
      },
      'after-commit callback failed',
    );
  }
}
