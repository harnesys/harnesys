import type { PendingSessionEvent, SessionEvent } from 'harnesys';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import type { PendingCheckpointStore } from '../runtime/pending-checkpoint.store.ts';
import { requireRunTransactionExecutor, runStoreSessionOf } from '../runtime/run-append-context.ts';
import { SqliteRunEventStore } from '../runtime/sqlite-run-events.adapter.ts';

export class ImmediateRunEventStore extends SqliteRunEventStore {
  override appendForThread(
    threadId: string,
    runId: string,
    events: PendingSessionEvent[],
  ): Promise<SessionEvent[]> {
    return this.deps.transactions.runInTransaction(this.deps.orgId, () =>
      this.appendWithinTx(requireRunTransactionExecutor(this.deps.orgId), runId, threadId, events),
    );
  }
}

export function immediateEventsOf(
  orgId: string,
  session: OrgSession,
  transactions: OrgTransactionPort,
  checkpoints: PendingCheckpointStore,
): ImmediateRunEventStore {
  return new ImmediateRunEventStore({
    orgId,
    session: runStoreSessionOf(session),
    transactions,
    checkpoints,
  });
}
