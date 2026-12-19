import { type RefObject, useCallback, useEffect, useRef } from 'react';

export function useTabScroll({
  enabled,
  viewportRef,
  boxRef,
  onStateChange,
  controllerRef,
}: {
  enabled: boolean;
  viewportRef: RefObject<HTMLDivElement | null>;
  boxRef: RefObject<HTMLDivElement | null>;
  onStateChange?: (state: { left: boolean; right: boolean }) => void;
  controllerRef?: RefObject<((direction: -1 | 1) => void) | null>;
}) {
  const scrollStateRef = useRef<{ left: boolean; right: boolean } | null>(null);
  const updateScrollState = useCallback(() => {
    if (!enabled) {
      return;
    }
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }
    const max = viewport.scrollWidth - viewport.clientWidth;
    const next = {
      left: viewport.scrollLeft > 1,
      right: max > 1 && viewport.scrollLeft < max - 1,
    };
    const previous = scrollStateRef.current;
    if (previous && previous.left === next.left && previous.right === next.right) {
      return;
    }
    scrollStateRef.current = next;
    onStateChange?.(next);
  }, [enabled, viewportRef, onStateChange]);
  const scrollTabsBy = useCallback(
    (direction: -1 | 1) => {
      const viewport = viewportRef.current;
      if (!viewport) {
        return;
      }
      const step = Math.max(120, Math.floor(viewport.clientWidth * 0.7));
      viewport.scrollBy({ left: direction * step, behavior: 'smooth' });
    },
    [viewportRef],
  );
  useEffect(() => {
    if (!enabled) {
      return;
    }
    updateScrollState();
    const viewport = viewportRef.current;
    const box = boxRef.current;
    if (!viewport) {
      return;
    }
    viewport.addEventListener('scroll', updateScrollState, { passive: true });
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(viewport);
    if (box) {
      observer.observe(box);
    }
    return () => {
      viewport.removeEventListener('scroll', updateScrollState);
      observer.disconnect();
    };
  }, [enabled, boxRef, updateScrollState, viewportRef]);
  useEffect(() => {
    if (!enabled) {
      return;
    }
    if (controllerRef) {
      controllerRef.current = scrollTabsBy;
    }
    return () => {
      if (controllerRef && controllerRef.current === scrollTabsBy) {
        controllerRef.current = null;
      }
    };
  }, [enabled, controllerRef, scrollTabsBy]);
}
