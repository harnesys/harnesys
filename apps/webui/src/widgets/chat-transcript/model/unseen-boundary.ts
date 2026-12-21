import { useEffect, useRef } from 'react';
import { useSessionStore } from '@/entities/session';

export function useUnseenBoundary(
  threadId: string,
  active: boolean,
  unread: boolean,
  hasEvents: boolean,
): number | null {
  const captured = useRef<{ threadId: string; show: boolean } | null>(null);
  const viewedSeq = useSessionStore((state) =>
    active && captured.current?.show === true ? state.viewedSeq[threadId] : undefined,
  );
  const hydrateViewedSeq = useSessionStore((state) => state.hydrateViewedSeq);
  useEffect(() => {
    if (!active) {
      captured.current = null;
      return;
    }
    if (!hasEvents || captured.current?.threadId === threadId) {
      return;
    }
    hydrateViewedSeq(threadId);
    captured.current = { threadId, show: unread };
  }, [active, threadId, unread, hasEvents, hydrateViewedSeq]);
  if (!active || viewedSeq === undefined || !captured.current?.show) {
    return null;
  }
  return captured.current.threadId === threadId ? viewedSeq : null;
}
