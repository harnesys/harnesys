import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useSessionStore } from '@/entities/session';
import { refreshThread } from '@/features/desk';
import {
  AROUND_RUN_ID_PARAM,
  AROUND_THREAD_SEQ_PARAM,
  parseAroundRunId,
  parseAroundThreadSeq,
} from '@/shared/config/routes';

export function useSyncedThread(threadId: string | null): boolean {
  const loaded = useSessionStore((state) =>
    threadId ? state.history[threadId] !== undefined : false,
  );
  const [searchParams] = useSearchParams();
  const aroundThreadSeq = parseAroundThreadSeq(searchParams.get(AROUND_THREAD_SEQ_PARAM));
  const aroundRunId = parseAroundRunId(searchParams.get(AROUND_RUN_ID_PARAM));
  const [fetched, setFetched] = useState(false);
  const centered = useRef<string | null>(null);
  useEffect(() => {
    if (!threadId) {
      return;
    }
    const session = useSessionStore.getState();
    if (!session.mountedThreads.includes(threadId)) {
      session.setMountedThreads([...session.mountedThreads, threadId]);
    }
    return () => {
      const current = useSessionStore.getState();
      if (current.mountedThreads.includes(threadId)) {
        current.setMountedThreads(current.mountedThreads.filter((id) => id !== threadId));
      }
    };
  }, [threadId]);
  useEffect(() => {
    setFetched(false);
    if (!threadId) {
      return;
    }
    let centerKey: string | null = null;
    if (aroundThreadSeq !== undefined) {
      centerKey = `${threadId}:seq:${aroundThreadSeq}`;
    } else if (aroundRunId !== undefined) {
      centerKey = `${threadId}:run:${aroundRunId}`;
    }
    const covered =
      aroundRunId === undefined &&
      (aroundThreadSeq === undefined || windowCoversSeq(threadId, aroundThreadSeq));
    if (loaded && (centerKey === null || centered.current === centerKey || covered)) {
      if (centerKey !== null) {
        centered.current = centerKey;
      }
      return;
    }
    if (centerKey !== null) {
      centered.current = centerKey;
    }
    let cancelled = false;
    let focus: { force: boolean; aroundThreadSeq?: number; aroundRunId?: string } | undefined;
    if (aroundThreadSeq !== undefined) {
      focus = { force: true, aroundThreadSeq };
    } else if (aroundRunId !== undefined) {
      focus = { force: true, aroundRunId };
    }
    void refreshThread(threadId, focus)
      .then(() => {
        if (cancelled) {
          return;
        }
        setFetched(true);
      })
      .catch(() => {
        if (!cancelled) {
          setFetched(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [threadId, loaded, aroundThreadSeq, aroundRunId]);
  return loaded || fetched;
}

export function useThreadHistoryPrefetch(threadId: string | null): void {
  const [searchParams] = useSearchParams();
  const aroundThreadSeq = parseAroundThreadSeq(searchParams.get(AROUND_THREAD_SEQ_PARAM));
  const aroundRunId = parseAroundRunId(searchParams.get(AROUND_RUN_ID_PARAM));
  useEffect(() => {
    if (!threadId || aroundThreadSeq !== undefined || aroundRunId !== undefined) {
      return;
    }
    void refreshThread(threadId).catch(() => {});
  }, [threadId, aroundThreadSeq, aroundRunId]);
}

function windowCoversSeq(threadId: string, threadSeq: number): boolean {
  const window = useSessionStore.getState().history[threadId];
  return (
    window !== undefined && threadSeq >= window.minThreadSeq && threadSeq <= window.maxThreadSeq
  );
}
