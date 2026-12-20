import {
  isTerminalWorkflowRunStatus,
  type WorkflowRun,
  type WorkflowRunSseFrame,
} from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { syncWorkflowRunDetailCache } from '@/features/workflows/library/model/workflow-watch';
import {
  getWorkflowRunEventsStream,
  streamWorkflowRunEvents,
  workflowRunQuery,
} from '@/shared/api/workflows';
import { errorStatusOf } from '../model/run-controls';
import {
  applyRunSseBatch,
  emptyRunStreamState,
  mergeRunQueryData,
  RUN_SSE_MAX_BATCH,
  type RunSseEffect,
  type RunStreamState,
} from '../model/run-sse';

export type RunStreamConnection =
  | 'idle'
  | 'connecting'
  | 'open'
  | 'reconnecting'
  | 'closed'
  | 'forbidden'
  | 'not_found'
  | 'error';

export interface UseRunLiveOptions {
  orgId: string;
  runId: string;
  enabled?: boolean;
  seedRun?: WorkflowRun;
}

export interface UseRunLiveResult {
  state: RunStreamState;
  connection: RunStreamConnection;
  streamError: string | null;
  isLoading: boolean;
  queryError: unknown;
  refetch: () => Promise<void>;
}

const SSE_FLUSH_MS = 40;

function isAbortError(error: unknown): boolean {
  if (
    typeof DOMException !== 'undefined' &&
    error instanceof DOMException &&
    error.name === 'AbortError'
  ) {
    return true;
  }
  return error instanceof Error && error.name === 'AbortError';
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return 'Stream connection failed';
}

function isPermanentStreamError(status: number | null): boolean {
  return status !== null && status >= 400 && status < 500 && status !== 408 && status !== 429;
}

interface StreamFailure {
  stop: boolean;
  connection: RunStreamConnection;
}

function classifyStreamFailure(error: unknown): StreamFailure {
  if (isAbortError(error)) {
    return { stop: true, connection: 'closed' };
  }
  const status = errorStatusOf(error);
  if (status === 403) {
    return { stop: true, connection: 'forbidden' };
  }
  if (status === 404) {
    return { stop: true, connection: 'not_found' };
  }
  if (isPermanentStreamError(status)) {
    return { stop: true, connection: 'error' };
  }
  return { stop: false, connection: 'reconnecting' };
}

function retryDelayMs(attempt: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5));
}

function streamCompleted(frame: WorkflowRunSseFrame, run: WorkflowRun | null): boolean {
  if (frame.kind === 'settled') {
    return true;
  }
  return run !== null && isTerminalWorkflowRunStatus(run.status);
}

export function useRunLive(options: UseRunLiveOptions): UseRunLiveResult {
  const { orgId, runId, enabled = true, seedRun } = options;
  const active = enabled && orgId.length > 0 && runId.length > 0;
  const queryClient = useQueryClient();
  const query = useQuery({
    ...workflowRunQuery(orgId, runId),
    enabled: active,
  });
  const [state, setState] = useState<RunStreamState>(() => emptyRunStreamState());
  const stateRef = useRef(state);
  const [connection, setConnection] = useState<RunStreamConnection>('idle');
  const [streamError, setStreamError] = useState<string | null>(null);
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const seededRef = useRef<string>('');

  const scopeKey = `${orgId}:${runId}`;
  useEffect(() => {
    if (scopeKey.length === 0) {
      return;
    }
    stateRef.current = emptyRunStreamState();
    setState(stateRef.current);
    setConnection('idle');
    setStreamError(null);
    seededRef.current = '';
  }, [scopeKey]);

  useEffect(() => {
    if (query.data === undefined || !active) {
      return;
    }
    const merged = mergeRunQueryData(stateRef.current, query.data);
    stateRef.current = merged;
    setState(merged);
  }, [query.data, active]);

  useEffect(() => {
    if (!active || seedRun === undefined) {
      return;
    }
    if (seededRef.current === seedRun.id && stateRef.current.run !== null) {
      return;
    }
    if (stateRef.current.run !== null) {
      return;
    }
    seededRef.current = seedRun.id;
    const seeded: RunStreamState = { ...stateRef.current, run: seedRun };
    stateRef.current = seeded;
    setState(seeded);
  }, [active, seedRun]);

  useEffect(() => {
    if (!active) {
      return;
    }
    if (reconnectNonce < 0) {
      return;
    }
    let cancelled = false;
    let abort: AbortController | null = null;
    let buffer: WorkflowRunSseFrame[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const wait = (ms: number): Promise<void> =>
      new Promise((resolve) => {
        const timer = setTimeout(resolve, ms);
        abort?.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });

    const applyEffects = (effects: readonly RunSseEffect[], state: RunStreamState): void => {
      let needsReconnect = false;
      for (const effect of effects) {
        if (effect.kind === 'sync') {
          syncWorkflowRunDetailCache(queryClient, orgId, runId, state);
        } else if (effect.kind === 'settled') {
          syncWorkflowRunDetailCache(queryClient, orgId, runId, state);
        } else if (effect.kind === 'reconnect') {
          needsReconnect = true;
        }
      }
      if (needsReconnect && !cancelled) {
        setReconnectNonce((current) => current + 1);
      }
    };

    const flush = (): void => {
      flushTimer = null;
      const frames = buffer;
      buffer = [];
      if (cancelled || frames.length === 0) {
        return;
      }
      const result = applyRunSseBatch(stateRef.current, frames);
      stateRef.current = result.state;
      setState(result.state);
      syncWorkflowRunDetailCache(queryClient, orgId, runId, result.state);
      applyEffects(result.effects, result.state);
    };

    const enqueue = (frame: WorkflowRunSseFrame): void => {
      buffer.push(frame);
      if (frame.kind !== 'event' || buffer.length >= RUN_SSE_MAX_BATCH) {
        if (flushTimer !== null) {
          clearTimeout(flushTimer);
          flushTimer = null;
        }
        flush();
        return;
      }
      if (flushTimer === null) {
        flushTimer = setTimeout(flush, SSE_FLUSH_MS);
      }
    };

    const readStream = async (response: Response): Promise<boolean> => {
      for await (const frame of streamWorkflowRunEvents(response)) {
        if (cancelled) {
          return false;
        }
        enqueue(frame);
        if (streamCompleted(frame, stateRef.current.run)) {
          setConnection('closed');
          return false;
        }
      }
      return !cancelled;
    };

    const handleStreamFailure = async (error: unknown): Promise<boolean> => {
      if (cancelled) {
        return true;
      }
      const failure = classifyStreamFailure(error);
      if (failure.stop) {
        setConnection(failure.connection);
        if (failure.connection !== 'closed') {
          setStreamError(errorMessage(error));
        }
        return true;
      }
      setStreamError(errorMessage(error));
      setConnection('reconnecting');
      attempt += 1;
      await wait(retryDelayMs(attempt));
      return false;
    };

    const openAttempt = async (): Promise<boolean> => {
      const lastSeq = stateRef.current.lastSeq;
      const controller = new AbortController();
      abort = controller;
      setConnection((current) => (current === 'reconnecting' ? 'reconnecting' : 'connecting'));
      const response = await getWorkflowRunEventsStream(
        orgId,
        runId,
        lastSeq > 0 ? lastSeq : undefined,
        controller.signal,
      );
      if (cancelled) {
        return false;
      }
      setConnection('open');
      setStreamError(null);
      attempt = 0;
      return readStream(response);
    };

    const connect = async (): Promise<void> => {
      while (!cancelled) {
        try {
          if (!(await openAttempt())) {
            return;
          }
        } catch (error) {
          if (await handleStreamFailure(error)) {
            return;
          }
          continue;
        }
        if (cancelled) {
          return;
        }
        setConnection('reconnecting');
        attempt += 1;
        await wait(retryDelayMs(attempt));
      }
    };

    void connect();
    return () => {
      cancelled = true;
      if (flushTimer !== null) {
        clearTimeout(flushTimer);
      }
      abort?.abort();
    };
  }, [active, orgId, runId, reconnectNonce, queryClient]);

  const refetch = async (): Promise<void> => {
    await query.refetch();
  };

  return {
    state,
    connection,
    streamError,
    isLoading: active && query.isPending && state.run === null,
    queryError: query.error,
    refetch,
  };
}
