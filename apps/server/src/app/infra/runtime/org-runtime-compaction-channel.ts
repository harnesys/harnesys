import type {
  CompactionOutcome,
  CompactionRequest,
  CompactionRequestSettle,
  RunEventFeed,
  RunLifecycleStore,
  SessionEvent,
} from 'harnesys';
import { RUN_NON_TERMINAL } from 'harnesys';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  enqueueCompactionRequest,
  hasPendingCompactionRequest,
  readCompactionOutcome,
  readCompactionRequest,
  settleCompactionRequest,
  takePendingCompactionRequest,
  withdrawCompactionRequest,
} from '../org-sqlite/compaction-request.store.ts';
import { type OrgExecutor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';

export interface CompactionChannel {
  request: (threadId: string, runId: string) => Promise<CompactionRequest | null>;
  settle: CompactionRequestSettle;
  enqueue: (request: CompactionRequest) => Promise<void>;
  awaitOutcome: (requestId: string, signal?: AbortSignal) => Promise<CompactionOutcome>;
  withdraw: (requestId: string) => Promise<void>;
  hasPending: (threadId: string) => Promise<boolean>;
}

export interface CompactionChannelDeps {
  orgId: string;
  provider: PersistenceProvider;
  transactions: OrgTransactionPort;
  lifecycle: Pick<RunLifecycleStore, 'get'>;
  feed: Pick<RunEventFeed, 'subscribe'>;
}

interface OutcomeWaiter {
  promise: Promise<CompactionOutcome>;
  resolve: (outcome: CompactionOutcome) => void;
}

interface OutcomeRace {
  promise: Promise<CompactionOutcome>;
  dispose: () => void;
}

interface WatchIo {
  readExecutor: () => Promise<OrgExecutor>;
  withdraw: (requestId: string) => Promise<void>;
}

const CANCELLED: CompactionOutcome = { compacted: false, reason: 'cancelled' };
const RUN_ENDED: CompactionOutcome = {
  compacted: false,
  error: 'run ended before compaction settled',
};

export function createCompactionChannel(deps: CompactionChannelDeps): CompactionChannel {
  const waiters = new Map<string, OutcomeWaiter>();

  function waiterOf(requestId: string): OutcomeWaiter {
    const existing = waiters.get(requestId);
    if (existing) {
      return existing;
    }
    let resolve: (outcome: CompactionOutcome) => void = () => {};
    const promise = new Promise<CompactionOutcome>((res) => {
      resolve = res;
    });
    const waiter = { promise, resolve };
    waiters.set(requestId, waiter);
    return waiter;
  }

  function resolveWaiter(requestId: string, outcome: CompactionOutcome): void {
    const waiter = waiters.get(requestId);
    if (!waiter) {
      return;
    }
    waiters.delete(requestId);
    waiter.resolve(outcome);
  }

  const sessionOf = () => deps.provider.openOrg(deps.orgId);
  const readExecutor = async (): Promise<OrgExecutor> =>
    kyselyExecutorFor(deps.orgId, await sessionOf());
  const runWrite = <T>(work: (executor: OrgExecutor) => Promise<T>): Promise<T> =>
    deps.transactions.runInTransaction(deps.orgId, async () => {
      const session = await sessionOf();
      return work(writeExecutorFor(deps.orgId, session));
    });

  const settle: CompactionRequestSettle = async (requestId, outcome) => {
    await runWrite(async (executor) => {
      await settleCompactionRequest(executor, deps.orgId, requestId, outcome);
      deps.transactions.afterCommit(deps.orgId, () => resolveWaiter(requestId, outcome));
    });
  };

  async function withdraw(requestId: string): Promise<void> {
    await runWrite((executor) => withdrawCompactionRequest(executor, deps.orgId, requestId));
  }

  async function awaitOutcome(requestId: string, signal?: AbortSignal): Promise<CompactionOutcome> {
    if (signal?.aborted) {
      return CANCELLED;
    }
    const persisted = await readCompactionOutcome(await readExecutor(), deps.orgId, requestId);
    if (persisted) {
      return persisted;
    }
    const waiter = waiterOf(requestId);
    const request = await readCompactionRequest(await readExecutor(), deps.orgId, requestId);
    const terminal = request?.targetRunId
      ? watchRunEnd(deps, request.targetRunId, requestId, { readExecutor, withdraw })
      : undefined;
    const abort = abortRace(signal);
    try {
      const racers = [waiter.promise, abort.promise];
      if (terminal) {
        racers.push(terminal.promise);
      }
      return await Promise.race(racers);
    } finally {
      waiters.delete(requestId);
      abort.dispose();
      terminal?.dispose();
    }
  }

  return {
    request: (threadId, runId) =>
      runWrite((executor) => takePendingCompactionRequest(executor, deps.orgId, threadId, runId)),
    settle,
    enqueue: (request) =>
      runWrite((executor) => enqueueCompactionRequest(executor, deps.orgId, request)),
    awaitOutcome,
    withdraw,
    hasPending: async (threadId) =>
      hasPendingCompactionRequest(await readExecutor(), deps.orgId, threadId),
  };
}

function abortRace(signal: AbortSignal | undefined): OutcomeRace {
  if (!signal) {
    return { promise: new Promise<CompactionOutcome>(() => {}), dispose: () => {} };
  }
  if (signal.aborted) {
    return { promise: Promise.resolve(CANCELLED), dispose: () => {} };
  }
  let onAbort = () => {};
  const promise = new Promise<CompactionOutcome>((resolve) => {
    onAbort = () => resolve(CANCELLED);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  return { promise, dispose: () => signal.removeEventListener('abort', onAbort) };
}

function watchRunEnd(
  deps: CompactionChannelDeps,
  runId: string,
  requestId: string,
  io: WatchIo,
): OutcomeRace {
  let iterator: AsyncIterator<SessionEvent> | undefined;
  let releaseDispose = () => {};
  const disposed = new Promise<void>((resolve) => {
    releaseDispose = resolve;
  });
  const disposeSignal = disposed.then(() => null);
  const settleOrWithdraw = async (): Promise<CompactionOutcome> => {
    const persisted = await readCompactionOutcome(await io.readExecutor(), deps.orgId, requestId);
    if (persisted) {
      return persisted;
    }
    await io.withdraw(requestId);
    return RUN_ENDED;
  };
  const promise = (async () => {
    const record = await deps.lifecycle.get(runId);
    if (!record || !RUN_NON_TERMINAL.includes(record.status)) {
      return await settleOrWithdraw();
    }
    iterator = deps.feed.subscribe(runId, record.lastSeq ?? 0)[Symbol.asyncIterator]();
    try {
      while (true) {
        const next = await Promise.race([iterator.next(), disposeSignal]);
        if (next === null || next.done) {
          break;
        }
      }
    } finally {
      void iterator.return?.(undefined);
    }
    return await settleOrWithdraw();
  })();
  return {
    promise,
    dispose: () => {
      releaseDispose();
      void iterator?.return?.(undefined);
    },
  };
}
