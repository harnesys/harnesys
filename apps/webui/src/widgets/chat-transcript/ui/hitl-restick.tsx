import type { SessionEvent } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { approvalsQuery, pendingAgentChangeOf } from '@/entities/approval';
import { useSessionStore } from '@/entities/session';
import { delegatedApprovalsOf, pendingHitl } from '@/features/send-message';
import { useOrgId } from '@/shared/config/location';
import { useMessageScroller, useMessageScrollerScrollable } from '@/shared/ui/message-scroller';

const EMPTY_EVENTS: SessionEvent[] = [];
const NAV_KEYS = new Set(['ArrowDown', 'ArrowUp', 'End', 'Home', 'PageDown', 'PageUp', ' ']);
const BOTTOM_THRESHOLD = 24;

export function useHitlPromptKey(threadId: string, active: boolean): string | null {
  const pending = useSessionStore((state) => pendingHitl(state.events[threadId] ?? EMPTY_EVENTS));
  const orgId = useOrgId() ?? '';
  const approvals = useQuery(approvalsQuery(orgId)).data?.items;
  if (!active) {
    return null;
  }
  const pendingChange = pendingAgentChangeOf(approvals, threadId);
  if (pendingChange !== null) {
    return `approval:${pendingChange.id}`;
  }
  if (pending !== null) {
    return `ask:${pending.askId}`;
  }
  const delegated = delegatedApprovalsOf(approvals ?? [], threadId);
  if (delegated.length > 0) {
    return `delegated:${delegated.map((approval) => approval.id).join(',')}`;
  }
  return null;
}

export function HitlRestick({
  hitlKey,
  viewportRef,
}: {
  hitlKey: string | null;
  viewportRef: RefObject<HTMLDivElement | null>;
}) {
  const { scrollToEnd } = useMessageScroller();
  const { end } = useMessageScrollerScrollable();
  const previousKey = useRef(hitlKey);
  const wasAtBottom = useRef(!end);
  if (hitlKey !== null) {
    wasAtBottom.current = !end;
  }
  useLayoutEffect(() => {
    const previous = previousKey.current;
    previousKey.current = hitlKey;
    if (previous === null || previous === hitlKey || !wasAtBottom.current) {
      return;
    }
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      scrollToEnd({ behavior: 'auto' });
      inner = window.requestAnimationFrame(() => {
        scrollToEnd({ behavior: 'auto' });
      });
    });
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
    };
  }, [hitlKey, scrollToEnd]);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }
    let following = true;
    let lastTop = viewport.scrollTop;
    let lastClientHeight = viewport.clientHeight;
    let lastScrollHeight = viewport.scrollHeight;
    let outer = 0;
    let inner = 0;
    const restick = () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
      outer = window.requestAnimationFrame(() => {
        scrollToEnd({ behavior: 'auto' });
        inner = window.requestAnimationFrame(() => {
          scrollToEnd({ behavior: 'auto' });
        });
      });
    };
    const release = () => {
      following = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (NAV_KEYS.has(event.key)) {
        following = false;
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const rect = viewport.getBoundingClientRect();
      if (event.clientX >= rect.left + viewport.clientWidth) {
        following = false;
      }
    };
    const onScroll = () => {
      const top = viewport.scrollTop;
      const clientHeight = viewport.clientHeight;
      const scrollHeight = viewport.scrollHeight;
      const movedUp = top < lastTop - 0.5;
      const layoutChanged = clientHeight !== lastClientHeight || scrollHeight !== lastScrollHeight;
      lastTop = top;
      lastClientHeight = clientHeight;
      lastScrollHeight = scrollHeight;
      if (scrollHeight - top - clientHeight <= BOTTOM_THRESHOLD) {
        following = true;
        return;
      }
      if (!following) {
        return;
      }
      if (movedUp && layoutChanged) {
        restick();
      } else if (movedUp) {
        following = false;
      }
    };
    const syncSize = () => {
      lastClientHeight = viewport.clientHeight;
      lastScrollHeight = viewport.scrollHeight;
    };
    const resizeObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncSize);
    resizeObserver?.observe(viewport);
    const content = viewport.querySelector<HTMLElement>('[role="log"]');
    if (content) {
      resizeObserver?.observe(content);
    }
    viewport.addEventListener('scroll', onScroll, { passive: true });
    viewport.addEventListener('wheel', release, { passive: true });
    viewport.addEventListener('touchmove', release, { passive: true });
    viewport.addEventListener('keydown', onKeyDown);
    viewport.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
      resizeObserver?.disconnect();
      viewport.removeEventListener('scroll', onScroll);
      viewport.removeEventListener('wheel', release);
      viewport.removeEventListener('touchmove', release);
      viewport.removeEventListener('keydown', onKeyDown);
      viewport.removeEventListener('pointerdown', onPointerDown);
    };
  }, [viewportRef, scrollToEnd]);
  return null;
}
