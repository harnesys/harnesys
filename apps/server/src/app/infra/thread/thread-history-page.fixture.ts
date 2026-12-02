import type { ThreadInsert } from '../../domain/thread/thread.ts';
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
  seedRunTree(threadId: string, runs: RunTuple[]): void;
  seedRunEvents(threadId: string, runId: string, events: EventTuple[]): void;
  seedLooseEvents(threadId: string, events: EventTuple[]): void;
  seedDeletion(threadId: string, from: number, to: number): void;
  seedRangeEvents(threadId: string, runId: string, count: number): void;
  dispose(): void;
}

export function createThreadHistoryHarness(home: string): ThreadHistoryHarness {
  const repo = createThreadRepoHarness(home);
  const adapter = new ThreadHistoryPageAdapter(repo.layout);
  const db = () => openOrgSqlite(repo.layout, ORG_1).db;
  const insertEvent = (
    threadId: string,
    threadSeq: number,
    type: string,
    metadata: Record<string, unknown> = {},
    runId: string | null = null,
  ): void => {
    db()
      .insert(runEventsTable)
      .values({
        orgId: ORG_1,
        threadId,
        threadSeq,
        runId,
        seq: threadSeq,
        type,
        timestamp: EVENT_TIMESTAMP + threadSeq,
        metadata: JSON.stringify(metadata),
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
    seedRunTree: (threadId, runs) => {
      for (const [runId, parentRunId] of runs) {
        repo.seedRun({
          runId,
          threadId,
          status: 'completed',
          createdAt: RUN_CREATED_AT,
          ...(parentRunId ? { parentRunId } : {}),
        });
      }
    },
    seedRunEvents: (threadId, runId, events) => {
      for (const [threadSeq, type, metadata] of events) {
        insertEvent(threadId, threadSeq, type, metadata, runId);
      }
    },
    seedLooseEvents: (threadId, events) => {
      for (const [threadSeq, type, metadata] of events) {
        insertEvent(threadId, threadSeq, type, metadata);
      }
    },
    seedDeletion: (threadId, from, to) => {
      db()
        .insert(threadLogDeletionsTable)
        .values({ threadId, fromThreadSeq: from, toThreadSeq: to, deletedAt: EVENT_TIMESTAMP })
        .run();
    },
    seedRangeEvents: (threadId, runId, count) => {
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
           SELECT ?, ?, x, ?, x, 'text-delta', ?, '{"text":"x"}', 0 FROM n`,
        )
        .run(count, ORG_1, threadId, runId, EVENT_TIMESTAMP);
    },
    dispose: () => {
      repo.dispose();
    },
  };
}
