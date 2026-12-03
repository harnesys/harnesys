import type { PendingSessionEvent, SessionEvent } from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import { TransactionHandleExpiredException } from '../../domain/persistence/transaction.error.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import {
  type RunEventStoreCapabilities,
  runEventStoreCapabilities,
} from '../persistence/run-event-store.capabilities.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

export interface RunAppendContext {
  park: boolean;
}

export interface RunWriteSession {
  readonly kysely: Kysely<OrgDB>;
  readonly kyselyReader: Kysely<OrgDB>;
}

export interface RunStoreSession extends RunWriteSession {
  readonly runEvents: RunEventStoreCapabilities;
}

export function runStoreSessionOf(session: OrgSession): RunStoreSession {
  return {
    kysely: session.kysely,
    kyselyReader: session.kyselyReader,
    runEvents: runEventStoreCapabilities(session, session.orgId),
  };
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
