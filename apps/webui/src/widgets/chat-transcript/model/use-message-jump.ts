import type { RefObject } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { FeedRun } from '@/entities/session';
import { useSessionStore } from '@/entities/session';
import { refreshThread } from '@/features/desk';
import { onMessageJumpRequest } from '@/features/message-quote';
import { runIndexForSeq } from './run-index-for-seq';

const MAX_SCROLL_ATTEMPTS = 120;
const MAX_REFRESH_ATTEMPTS = 3;

export interface MessageJumpWindow {
  reveal: (index: number) => void;
}

interface PendingJump {
  threadId: string;
  threadSeq: number;
  token: number;
  refreshes: number;
}

export function useMessageJump(
  threadId: string,
  active: boolean,
  runs: FeedRun[],
  window: MessageJumpWindow,
  panel: RefObject<HTMLElement | null>,
): void {
  const [pending, setPending] = useState<PendingJump | null>(null);
  const tokenRef = useRef(0);
  const refreshingRef = useRef<string | null>(null);

  useEffect(() => {
    if (!active) {
      return;
    }
    return onMessageJumpRequest((targetThreadId, threadSeq) => {
      if (targetThreadId !== threadId) {
        return;
      }
      tokenRef.current += 1;
      setPending({ threadId, threadSeq, token: tokenRef.current, refreshes: 0 });
    });
  }, [active, threadId]);

  useEffect(() => {
    if (!active || pending === null || pending.threadId !== threadId) {
      return;
    }
    const { threadSeq } = pending;
    if (!windowCoversSeq(threadId, threadSeq)) {
      if (pending.refreshes >= MAX_REFRESH_ATTEMPTS) {
        setPending((current) => (current?.token === pending.token ? null : current));
        return;
      }
      const key = `${threadId}:${threadSeq}`;
      if (refreshingRef.current === key) {
        return;
      }
      refreshingRef.current = key;
      void refreshThread(threadId, { force: true, aroundThreadSeq: threadSeq })
        .then(() => {
          if (refreshingRef.current === key) {
            refreshingRef.current = null;
          }
          tokenRef.current += 1;
          setPending((current) =>
            current?.token === pending.token
              ? {
                  ...current,
                  token: tokenRef.current,
                  refreshes: current.refreshes + 1,
                }
              : current,
          );
        })
        .catch(() => {
          if (refreshingRef.current === key) {
            refreshingRef.current = null;
          }
          setPending((current) => (current?.token === pending.token ? null : current));
        });
      return;
    }
    const index = runIndexForSeq(runs, threadSeq);
    if (index >= 0) {
      window.reveal(index);
    }
    let attempts = 0;
    let frame = 0;
    let cancelled = false;
    const attempt = () => {
      if (cancelled) {
        return;
      }
      const node = findTargetNode(threadSeq, panel.current, runs);
      if (node !== null) {
        scrollNodeIntoView(node);
        setPending((current) => (current?.token === pending.token ? null : current));
        return;
      }
      attempts += 1;
      if (attempts < MAX_SCROLL_ATTEMPTS) {
        frame = requestAnimationFrame(attempt);
        return;
      }
      setPending((current) => (current?.token === pending.token ? null : current));
    };
    frame = requestAnimationFrame(attempt);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [active, threadId, pending, runs, window, panel]);
}

export function revealThreadSeq(
  threadSeq: number,
  panel: HTMLElement | null,
  runs: FeedRun[],
): boolean {
  const node = findTargetNode(threadSeq, panel, runs);
  if (node === null) {
    return false;
  }
  scrollNodeIntoView(node);
  return true;
}

function windowCoversSeq(threadId: string, threadSeq: number): boolean {
  const window = useSessionStore.getState().history[threadId];
  return (
    window !== undefined && threadSeq >= window.minThreadSeq && threadSeq <= window.maxThreadSeq
  );
}

function findTargetNode(
  threadSeq: number,
  panel: HTMLElement | null,
  runs: FeedRun[],
): HTMLElement | null {
  const root = panel ?? document;
  const exact = root.querySelector<HTMLElement>(`[data-thread-seq="${threadSeq}"]`);
  if (exact !== null) {
    return exact;
  }
  const index = runIndexForSeq(runs, threadSeq);
  const run = index >= 0 ? runs[index] : undefined;
  if (run === undefined) {
    return null;
  }
  // Assistant answers are rendered under the run's lastThreadSeq (trailing journal
  // events such as memory usage can push it past the run.completed seq we matched).
  for (const candidate of [run.lastThreadSeq, run.firstThreadSeq]) {
    if (candidate === null || candidate === undefined) {
      continue;
    }
    const node = root.querySelector<HTMLElement>(`[data-thread-seq="${candidate}"]`);
    if (node !== null) {
      return node;
    }
  }
  const key = run.key;
  if (key === undefined) {
    return null;
  }
  for (const item of root.querySelectorAll<HTMLElement>('[data-message-id]')) {
    if (item.dataset.messageId === key) {
      return item;
    }
  }
  return null;
}

function scrollNodeIntoView(node: HTMLElement): void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  node.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  if (reduced) {
    return;
  }
  node.animate(
    [
      { backgroundColor: 'transparent' },
      { backgroundColor: 'color-mix(in oklab, var(--color-live) 18%, transparent)' },
      { backgroundColor: 'transparent' },
    ],
    { duration: 1200, easing: 'ease-out' },
  );
}
