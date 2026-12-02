import type { Database } from 'bun:sqlite';
import type { PendingSessionEvent, SessionEvent } from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import { TransactionHandleExpiredException } from '../../domain/persistence/transaction.error.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

export interface RunAppendContext {
  park: boolean;
}

export interface RunStoreSession {
  readonly kysely: Kysely<OrgDB>;
  readonly kyselyReader: Kysely<OrgDB>;
  readonly sqlite?: Database;
  readonly db?: OrgSqliteDb;
}

export interface SqliteRunStoreSession extends RunStoreSession {
  readonly sqlite: Database;
  readonly db: OrgSqliteDb;
}

export type RunWriteExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export type RunEventAppendWithinTx = (
  executor: RunWriteExecutor,
  runId: string,
  threadId: string,
  events: PendingSessionEvent[],
  context?: RunAppendContext,
) => SessionEvent[] | Promise<SessionEvent[]>;

export function requireRunTransactionExecutor(orgId: string): Transaction<OrgDB> {
  const executor = transactionExecutorOf(orgId);
  if (executor === undefined) {
    throw new TransactionHandleExpiredException(orgId);
  }
  return executor;
}

export function isThreadBusyError(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'thread_busy';
}
