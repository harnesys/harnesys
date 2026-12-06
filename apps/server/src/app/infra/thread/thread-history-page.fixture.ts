import type { ThreadInsert } from '../../domain/thread/thread.ts';
import { applyRunThreadLocatorsMigration } from '../org-sqlite/org-migrations.run-locators.ts';
import { openOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import { runEventsTable, threadLogDeletionsTable } from '../org-sqlite/schema/index.ts';
import { ThreadHistoryPageAdapter } from './thread-history-page.adapter.ts';
import {
  createThreadRepoHarness,
  ORG_1,
  type ThreadRepoHarness,
} from './thread-repository.fixture.ts';

const EVENT_TIMESTAMP = 1_700_000_000_000;
const RUN_CREATED_AT = '2026-01-01T00:00:00.000Z';

export type EventTuple = [threadSeq: number, type: string, metadata?: Record<string, unknown>];
export type RunTuple = [runId: string] | [runId: string, parentRunId: string];

export interface ThreadHistoryHarness {
  repo: ThreadRepoHarness;
  adapter: ThreadHistoryPageAdapter;
  seedThread(id: string, overrides?: Partial<ThreadInsert>): Promise<void>;
  seedRunTree(threadId: string, runs: RunTuple[], orgId?: string): void;
  seedRunEvents(threadId: string, runId: string, events: EventTuple[], orgId?: string): void;
  seedLooseEvents(threadId: string, events: EventTuple[], orgId?: string): void;
  seedDeletion(threadId: string, from: number, to: number, orgId?: string): void;
  seedRangeEvents(threadId: string, runId: string, count: number, orgId?: string): void;
  dispose(): void;
}

export function createThreadHistoryHarness(home: string): ThreadHistoryHarness {
  const repo = createThreadRepoHarness(home);
  const adapter = new ThreadHistoryPageAdapter(repo.provider);
  const db = () => openOrgSqlite(repo.layout, ORG_1).db;
  const refreshLocators = (): void => {
    applyRunThreadLocatorsMigration(openOrgSqlite(repo.layout, ORG_1).sqlite);
  };
  const insertEvent = (
    orgId: string,
    threadId: string,
    threadSeq: number,
    type: string,
    options: { metadata?: Record<string, unknown>; runId?: string | null } = {},
  ): void => {
    db()
      .insert(runEventsTable)
      .values({
        orgId,
        threadId,
        threadSeq,
        runId: options.runId ?? null,
        seq: threadSeq,
        type,
        timestamp: EVENT_TIMESTAMP + threadSeq,
        metadata: JSON.stringify(options.metadata ?? {}),
        conversational: 0,
      })
      .run();
  };

  return {
    repo,
    adapter,
    seedThread: async (id, overrides = {}) => {
      await repo.adapter.insert(repo.baseThread(id, overrides));
    },
    seedRunTree: (threadId, runs, orgId = ORG_1) => {
      for (const [runId, parentRunId] of runs) {
        repo.seedRun({
          runId,
          orgId,
          threadId,
          status: 'completed',
          createdAt: RUN_CREATED_AT,
          ...(parentRunId ? { parentRunId } : {}),
        });
      }
      refreshLocators();
    },
    seedRunEvents: (threadId, runId, events, orgId = ORG_1) => {
      for (const [threadSeq, type, metadata] of events) {
        insertEvent(orgId, threadId, threadSeq, type, { metadata, runId });
      }
      refreshLocators();
    },
    seedLooseEvents: (threadId, events, orgId = ORG_1) => {
      for (const [threadSeq, type, metadata] of events) {
        insertEvent(orgId, threadId, threadSeq, type, { metadata });
      }
    },
    seedDeletion: (threadId, from, to, orgId = ORG_1) => {
      db()
        .insert(threadLogDeletionsTable)
        .values({
          orgId,
          threadId,
          fromThreadSeq: from,
          toThreadSeq: to,
          deletedAt: EVENT_TIMESTAMP,
        })
        .run();
    },
    seedRangeEvents: (threadId, runId, count, orgId = ORG_1) => {
      openOrgSqlite(repo.layout, ORG_1)
        .sqlite.query(
          `WITH RECURSIVE n(x) AS (
             SELECT 1
             UNION ALL
             SELECT x + 1 FROM n WHERE x < ?
           )
           INSERT INTO run_events (
             org_id, thread_id, thread_seq, run_id, seq, type, timestamp, metadata, conversational
           )
           SELECT ?, ?, x, ?, x, 'model.usage', ?,
             '{"usage":{"model":"m","promptTokens":1,"generatedTokens":1},"text":"x"}', 0
           FROM n`,
        )
        .run(count, orgId, threadId, runId, EVENT_TIMESTAMP);
      refreshLocators();
    },
    dispose: () => {
      repo.dispose();
    },
  };
}
