import type { PendingSessionEvent, SessionEvent } from 'harnesys';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { SqliteRunEventStore } from '../runtime/sqlite-run-events.adapter.ts';

export class ImmediateRunEventStore extends SqliteRunEventStore {
  constructor(private readonly connection: OrgSqliteDb) {
    super(connection);
  }

  override appendForThread(
    threadId: string,
    runId: string,
    events: PendingSessionEvent[],
  ): Promise<SessionEvent[]> {
    try {
      const stored = this.connection.transaction(
        (tx) => this.appendWithinTx(tx as OrgSqliteDb, runId, threadId, events),
        { behavior: 'immediate' },
      );
      return Promise.resolve(stored);
    } catch (error) {
      return Promise.reject(error);
    }
  }
}
