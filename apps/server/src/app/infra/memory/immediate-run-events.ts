import type { PendingSessionEvent, SessionEvent } from 'harnesys';
import type { Kysely } from 'kysely';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { SqliteRunEventStore } from '../runtime/sqlite-run-events.adapter.ts';

export class ImmediateRunEventStore extends SqliteRunEventStore {
  constructor(
    private readonly connection: OrgSqliteDb,
    kysely: Kysely<OrgDB>,
  ) {
    super(connection, kysely);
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
