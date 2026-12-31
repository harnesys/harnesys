import { Injectable } from '@harnesys/brix';
import {
  THREAD_HISTORY_PAGE_MAX_BYTES,
  THREAD_HISTORY_PAGE_RUNS,
  THREAD_HISTORY_RANGE_MAX_EVENTS,
} from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import { projectThreadEvents } from '../../application/threads/thread-events-projection.ts';
import {
  ThreadHistoryPagePort,
  type ThreadHistoryPageRequest,
  type ThreadHistorySlice,
  type ThreadSyncSlice,
} from '../../domain/thread/thread-history-page.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { type RunEventRow, rowsToSessionEvents } from '../runtime/run-event-rows.ts';
import {
  boundaryLooseSeqsOf,
  eventRowsAfterOf,
  eventRowsInRangeOf,
  firstUserThreadSeqOf,
  hasEventsBeforeOf,
  loosePageOf,
  looseSeqsAfterOf,
  looseSeqsInRangeOf,
  maxThreadSeqOf,
  pageRowsOf,
  toolEventRowsOf,
  waitingForProfileIdOf,
} from './thread-history-page-events.query.ts';
import {
  hasRootStartAfterOf,
  hiddenRunsBeforeOf,
  parentRunIdOf,
  parentSelfSpawnRowsOf,
  rootRunIdOf,
  rootStartSeqOf,
  rootSubtreeRunIdsOf,
  rootsBeforeOf,
  runIdAtOrAfterOf,
  straddlesRangeOf,
  subtreeRunIdsOf,
} from './thread-history-page-runs.query.ts';
import {
  dedupe,
  emptySlice,
  minMaxEventSeqOf,
  minMaxThreadSeqOf,
  trimEventsToBytes,
} from './thread-history-page-selection.ts';
import { findActiveRun } from './thread-run-lookup.query.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class ThreadHistoryPageAdapter extends ThreadHistoryPagePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  private async readerOf(orgId: string): Promise<OrgExecutor> {
    const session = await this.provider.openOrg(orgId);
    return kyselyExecutorFor(orgId, session);
  }

  async syncSlice(
    orgId: string,
    threadId: string,
    afterThreadSeq: number,
    limit: number,
  ): Promise<ThreadSyncSlice> {
    const executor = await this.readerOf(orgId);
    const [serverMax, rows, deletions] = await Promise.all([
      maxThreadSeqOf(executor, orgId, threadId),
      eventRowsAfterOf(executor, orgId, threadId, afterThreadSeq, limit),
      executor
        .selectFrom('thread_log_deletions')
        .select(['from_thread_seq', 'to_thread_seq'])
        .where('org_id', '=', orgId)
        .where('thread_id', '=', threadId)
        .orderBy('from_thread_seq')
        .execute(),
    ]);
    return {
      rows: rowsToSessionEvents(rows),
      serverMax,
      deletions: deletions.map((row) => ({
        from: row.from_thread_seq,
        to: row.to_thread_seq,
      })),
    };
  }

  async waitingForProfileId(orgId: string, threadId: string): Promise<string | undefined> {
    const executor = await this.readerOf(orgId);
    return activeWaitingProfileIdOf(executor, orgId, threadId);
  }

  async listPage(
    orgId: string,
    threadId: string,
    request: ThreadHistoryPageRequest,
  ): Promise<ThreadHistorySlice> {
    const executor = await this.readerOf(orgId);
    const limit = request.limitRuns ?? THREAD_HISTORY_PAGE_RUNS;
    const before = request.beforeThreadSeq ?? null;
    const roots = await rootsBeforeOf(executor, orgId, threadId, before, limit);
    if (roots.length === 0) {
      return loosePageSlice(executor, orgId, threadId, before);
    }
    const pageRoots = roots.slice(0, limit);
    const pageStart = pageRoots.reduce(
      (min, root) => Math.min(min, root.start_seq),
      Number.POSITIVE_INFINITY,
    );
    const [runIds, boundary] = await Promise.all([
      rootSubtreeRunIdsOf(
        executor,
        orgId,
        pageRoots.map((root) => root.run_id),
      ),
      boundaryLooseSeqsOf(executor, orgId, threadId, pageStart),
    ]);
    const baseRows = await pageRowsOf(executor, orgId, threadId, runIds, boundary);
    const { minThreadSeq: baseMin, maxThreadSeq: baseMax } = minMaxThreadSeqOf(baseRows);
    const [inRangeLoose, afterLoose] = await Promise.all([
      looseSeqsInRangeOf(executor, orgId, threadId, baseMin, baseMax),
      before === null ? looseSeqsAfterOf(executor, orgId, threadId, baseMax) : [],
    ]);
    const boundarySet = new Set(boundary);
    const extraLoose = dedupe([...inRangeLoose, ...afterLoose]).filter(
      (seq) => !boundarySet.has(seq),
    );
    const rows =
      extraLoose.length > 0
        ? mergeRowsByThreadSeq([
            baseRows,
            await pageRowsOf(executor, orgId, threadId, [], extraLoose),
          ])
        : baseRows;
    const rawEvents = rowsToSessionEvents(rows);
    const projectedEvents = projectThreadEvents(rawEvents) as SessionEvent[];
    const { events, trimmed } = trimEventsToBytes(projectedEvents, THREAD_HISTORY_PAGE_MAX_BYTES);
    const { minThreadSeq, maxThreadSeq } = trimmed
      ? minMaxEventSeqOf(events)
      : minMaxThreadSeqOf(rows);
    const [hasMoreEvents, hiddenRunsBefore, firstUserThreadSeq, waitingForProfileId] =
      await Promise.all([
        roots.length > limit ? true : hasEventsBeforeOf(executor, orgId, threadId, minThreadSeq),
        hiddenRunsBeforeOf(executor, orgId, threadId, minThreadSeq),
        firstUserThreadSeqOf(executor, orgId, threadId),
        activeWaitingProfileIdOf(executor, orgId, threadId),
      ]);
    return {
      events,
      minThreadSeq,
      maxThreadSeq,
      hasMoreBefore: hasMoreEvents,
      hasMoreAfter: false,
      hiddenRunsBefore,
      firstUserThreadSeq,
      waitingForProfileId,
      complete: true,
    };
  }

  async listRange(
    orgId: string,
    threadId: string,
    fromThreadSeq: number,
    toThreadSeq: number,
  ): Promise<ThreadHistorySlice> {
    const executor = await this.readerOf(orgId);
    const [rows, straddling, firstUserThreadSeq, waitingForProfileId] = await Promise.all([
      eventRowsInRangeOf(executor, orgId, threadId, fromThreadSeq, toThreadSeq),
      straddlesRangeOf(executor, orgId, threadId, fromThreadSeq, toThreadSeq),
      firstUserThreadSeqOf(executor, orgId, threadId),
      activeWaitingProfileIdOf(executor, orgId, threadId),
    ]);
    const { minThreadSeq, maxThreadSeq } = minMaxThreadSeqOf(rows);
    return {
      events: projectThreadEvents(rowsToSessionEvents(rows)) as SessionEvent[],
      minThreadSeq,
      maxThreadSeq,
      hasMoreBefore: false,
      hasMoreAfter: rows.length > THREAD_HISTORY_RANGE_MAX_EVENTS,
      hiddenRunsBefore: null,
      firstUserThreadSeq,
      waitingForProfileId,
      complete: !straddling,
    };
  }

  async listAroundRun(orgId: string, threadId: string, runId: string): Promise<ThreadHistorySlice> {
    const executor = await this.readerOf(orgId);
    let start = await rootStartSeqOf(executor, orgId, threadId, runId);
    if (start === null) {
      const rootRunId = await rootRunIdOf(executor, orgId, threadId, runId);
      if (rootRunId === undefined || rootRunId === runId) {
        return emptySliceOf(executor, orgId, threadId);
      }
      start = await rootStartSeqOf(executor, orgId, threadId, rootRunId);
    }
    if (start === null) {
      return emptySliceOf(executor, orgId, threadId);
    }
    return await this.listAround(orgId, threadId, start);
  }

  async listAround(
    orgId: string,
    threadId: string,
    aroundThreadSeq: number,
  ): Promise<ThreadHistorySlice> {
    const executor = await this.readerOf(orgId);
    const runId = await runIdAtOrAfterOf(executor, orgId, threadId, aroundThreadSeq);
    if (runId === undefined) {
      return emptySliceOf(executor, orgId, threadId);
    }
    const rootRunId = await rootRunIdOf(executor, orgId, threadId, runId);
    if (rootRunId === undefined) {
      return emptySliceOf(executor, orgId, threadId);
    }
    const rootStart = await rootStartSeqOf(executor, orgId, threadId, rootRunId);
    if (rootStart === null) {
      return emptySliceOf(executor, orgId, threadId);
    }
    const [runIds, boundary] = await Promise.all([
      rootSubtreeRunIdsOf(executor, orgId, [rootRunId]),
      boundaryLooseSeqsOf(executor, orgId, threadId, rootStart),
    ]);
    const rows = await pageRowsOf(executor, orgId, threadId, runIds, boundary);
    const { minThreadSeq, maxThreadSeq } = minMaxThreadSeqOf(rows);
    const [hiddenRunsBefore, hasMoreAfter, firstUserThreadSeq, waitingForProfileId] =
      await Promise.all([
        hiddenRunsBeforeOf(executor, orgId, threadId, minThreadSeq),
        hasRootStartAfterOf(executor, orgId, threadId, maxThreadSeq),
        firstUserThreadSeqOf(executor, orgId, threadId),
        activeWaitingProfileIdOf(executor, orgId, threadId),
      ]);
    return {
      events: projectThreadEvents(rowsToSessionEvents(rows)) as SessionEvent[],
      minThreadSeq,
      maxThreadSeq,
      hasMoreBefore: hiddenRunsBefore > 0,
      hasMoreAfter,
      hiddenRunsBefore,
      firstUserThreadSeq,
      waitingForProfileId,
      complete: true,
    };
  }

  async listRunSubtree(orgId: string, threadId: string, runId: string): Promise<SessionEvent[]> {
    const executor = await this.readerOf(orgId);
    const subtree = await subtreeRunIdsOf(executor, orgId, [runId]);
    if (subtree.length === 0) {
      return [];
    }
    const parentRunId = await parentRunIdOf(executor, orgId, runId);
    const rows = await pageRowsOf(executor, orgId, threadId, subtree, []);
    if (parentRunId === null) {
      return rowsToSessionEvents(rows);
    }
    const markers = await parentSelfSpawnRowsOf(executor, orgId, threadId, parentRunId, runId);
    return rowsToSessionEvents(mergeRowsByThreadSeq([rows, markers]));
  }

  async listToolEvents(orgId: string, threadId: string): Promise<SessionEvent[]> {
    const executor = await this.readerOf(orgId);
    return rowsToSessionEvents(await toolEventRowsOf(executor, orgId, threadId));
  }
}

function mergeRowsByThreadSeq(groups: readonly RunEventRow[][]): RunEventRow[] {
  const bySeq = new Map<number, RunEventRow>();
  for (const group of groups) {
    for (const row of group) {
      bySeq.set(row.thread_seq, row);
    }
  }
  return [...bySeq.values()].sort((left, right) => left.thread_seq - right.thread_seq);
}

async function activeWaitingProfileIdOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
): Promise<string | undefined> {
  const activeRun = await findActiveRun(executor, orgId, threadId);
  if (activeRun?.status !== 'waiting') {
    return undefined;
  }
  return waitingForProfileIdOf(executor, orgId, threadId);
}

async function emptySliceOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
): Promise<ThreadHistorySlice> {
  return emptySlice(
    await firstUserThreadSeqOf(executor, orgId, threadId),
    await activeWaitingProfileIdOf(executor, orgId, threadId),
  );
}

async function loosePageSlice(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  beforeThreadSeq: number | null,
): Promise<ThreadHistorySlice> {
  const { seqs, hasMore } = await loosePageOf(executor, orgId, threadId, beforeThreadSeq);
  if (seqs.length === 0) {
    return emptySliceOf(executor, orgId, threadId);
  }
  const rows = await pageRowsOf(executor, orgId, threadId, [], seqs);
  const rawEvents = rowsToSessionEvents(rows);
  const { events, trimmed } = trimEventsToBytes(
    projectThreadEvents(rawEvents) as SessionEvent[],
    THREAD_HISTORY_PAGE_MAX_BYTES,
  );
  const { minThreadSeq, maxThreadSeq } = trimmed
    ? minMaxEventSeqOf(events)
    : minMaxThreadSeqOf(rows);
  const [firstUserThreadSeq, waitingForProfileId] = await Promise.all([
    firstUserThreadSeqOf(executor, orgId, threadId),
    activeWaitingProfileIdOf(executor, orgId, threadId),
  ]);
  return {
    events,
    minThreadSeq,
    maxThreadSeq,
    hasMoreBefore: hasMore || trimmed,
    hasMoreAfter: false,
    hiddenRunsBefore: 0,
    firstUserThreadSeq,
    waitingForProfileId,
    complete: true,
  };
}
