import type { IssueRecord } from '@harnesys/studio-shared';
import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  buildRange,
  clampPxPerDay,
  type RoadmapRange,
  type RoadmapSettings,
} from '../../model/roadmap-time';
import { useRoadmapWheelZoom } from './use-roadmap-wheel';
import { anchorScrollLeft, dayAtCursorX, type PendingScroll, type ZoomAnchor } from './zoom-anchor';

const ZOOM_COMMIT_DELAY_MS = 150;
const RULER_ZOOM_SENSITIVITY = 0.004;
const RULER_CORNER_SELECTOR = '[data-roadmap-corner]';

interface RulerGesture {
  pointerId: number;
  startY: number;
  startPx: number;
  anchor: ZoomAnchor;
}

interface RoadmapZoomOptions {
  scrollRef: RefObject<HTMLDivElement | null>;
  scheduled: IssueRecord[];
  now: number;
  timeZone: string;
  persistedPxPerDay: number;
  listWidth: number;
  onSettingsChange: (patch: Partial<RoadmapSettings>) => void;
}

export interface RoadmapRulerZoom {
  active: boolean;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
}

export interface RoadmapZoom {
  range: RoadmapRange;
  pxPerDay: number;
  active: boolean;
  ready: boolean;
  applyPreset: (pxPerDay: number) => void;
  ruler: RoadmapRulerZoom;
}

export function useRoadmapZoom({
  scrollRef,
  scheduled,
  now,
  timeZone,
  persistedPxPerDay,
  listWidth,
  onSettingsChange,
}: RoadmapZoomOptions): RoadmapZoom {
  const [pxPerDay, setPxPerDay] = useState(persistedPxPerDay);
  const [rulerActive, setRulerActive] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(0);
  const timelineViewport = Math.max(0, viewportWidth - listWidth);
  const range = buildRange(scheduled, now, pxPerDay, timelineViewport, timeZone);
  const rangeRef = useRef(range);
  const pxRef = useRef(pxPerDay);
  const listWidthRef = useRef(listWidth);
  const pendingScrollRef = useRef<PendingScroll | null>(null);
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rulerRef = useRef<RulerGesture | null>(null);
  const rulerYRef = useRef(0);
  const rulerFrameRef = useRef<number | null>(null);
  const onSettingsChangeRef = useRef(onSettingsChange);

  useEffect(() => {
    onSettingsChangeRef.current = onSettingsChange;
  }, [onSettingsChange]);

  useLayoutEffect(() => {
    pxRef.current = pxPerDay;
    rangeRef.current = range;
    listWidthRef.current = listWidth;
  });

  useEffect(() => {
    setPxPerDay(persistedPxPerDay);
  }, [persistedPxPerDay]);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (element === null) {
      return;
    }
    const update = () => setViewportWidth(element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [scrollRef]);

  const scheduleCommit = (next: number) => {
    if (commitTimerRef.current !== null) {
      clearTimeout(commitTimerRef.current);
    }
    commitTimerRef.current = setTimeout(() => {
      commitTimerRef.current = null;
      onSettingsChangeRef.current({ pxPerDay: next });
    }, ZOOM_COMMIT_DELAY_MS);
  };

  const applyZoom = (next: number, anchor: ZoomAnchor): boolean => {
    const element = scrollRef.current;
    if (element === null || next === pxRef.current) {
      return false;
    }
    const nextRange = buildRange(scheduled, now, next, timelineViewport, timeZone);
    const contentWidth = (nextRange.end - nextRange.start) * next + listWidth;
    const maxScroll = Math.max(0, contentWidth - element.clientWidth);
    const target = anchorScrollLeft({
      anchorDay: anchor.day,
      cursorX: anchor.cursorX,
      listWidth,
      rangeStart: nextRange.start,
      pxPerDay: next,
      maxScroll,
    });
    rangeRef.current = nextRange;
    pxRef.current = next;
    pendingScrollRef.current = { px: next, target };
    element.scrollLeft = target;
    setPxPerDay(next);
    return true;
  };

  useRoadmapWheelZoom({
    scrollRef,
    listWidthRef,
    pxRef,
    rangeRef,
    pendingScrollRef,
    applyZoom,
    scheduleCommit,
  });

  useLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    if (pending === null || pending.px !== pxPerDay) {
      return;
    }
    pendingScrollRef.current = null;
    const element = scrollRef.current;
    if (element !== null) {
      element.scrollLeft = pending.target;
    }
  }, [scrollRef, pxPerDay]);

  useEffect(() => {
    return () => {
      if (rulerFrameRef.current !== null) {
        cancelAnimationFrame(rulerFrameRef.current);
      }
      if (commitTimerRef.current === null) {
        return;
      }
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
      onSettingsChangeRef.current({ pxPerDay: pxRef.current });
    };
  }, []);

  const applyPreset = (presetPxPerDay: number) => {
    const next = clampPxPerDay(presetPxPerDay);
    if (next === range.pxPerDay) {
      return;
    }
    const element = scrollRef.current;
    if (element !== null) {
      const cursorX = (element.clientWidth + listWidth) / 2;
      const anchor: ZoomAnchor = {
        day: dayAtCursorX(
          cursorX,
          listWidth,
          pendingScrollRef.current?.target ?? element.scrollLeft,
          range.start,
          range.pxPerDay,
        ),
        cursorX,
      };
      applyZoom(next, anchor);
    }
    if (commitTimerRef.current !== null) {
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    onSettingsChange({ pxPerDay: next });
  };

  const flushRuler = () => {
    rulerFrameRef.current = null;
    const gesture = rulerRef.current;
    if (gesture === null) {
      return;
    }
    const next = clampPxPerDay(
      gesture.startPx * Math.exp((rulerYRef.current - gesture.startY) * RULER_ZOOM_SENSITIVITY),
    );
    if (applyZoom(next, gesture.anchor)) {
      scheduleCommit(next);
    }
  };

  const onRulerPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) {
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest(RULER_CORNER_SELECTOR) !== null) {
      return;
    }
    const element = scrollRef.current;
    if (element === null) {
      return;
    }
    const rect = element.getBoundingClientRect();
    const cursorX = Math.max(listWidthRef.current, event.clientX - rect.left);
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    rulerYRef.current = event.clientY;
    rulerRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startPx: pxRef.current,
      anchor: {
        day: dayAtCursorX(
          cursorX,
          listWidthRef.current,
          pendingScrollRef.current?.target ?? element.scrollLeft,
          rangeRef.current.start,
          pxRef.current,
        ),
        cursorX,
      },
    };
    setRulerActive(true);
  };

  const onRulerPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = rulerRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    rulerYRef.current = event.clientY;
    if (rulerFrameRef.current === null) {
      rulerFrameRef.current = requestAnimationFrame(flushRuler);
    }
  };

  const onRulerPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = rulerRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) {
      return;
    }
    rulerYRef.current = event.clientY;
    if (rulerFrameRef.current !== null) {
      cancelAnimationFrame(rulerFrameRef.current);
      rulerFrameRef.current = null;
    }
    flushRuler();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    rulerRef.current = null;
    setRulerActive(false);
  };

  const onRulerPointerCancel = (event: ReactPointerEvent<HTMLElement>) => {
    if (rulerRef.current?.pointerId !== event.pointerId) {
      return;
    }
    if (rulerFrameRef.current !== null) {
      cancelAnimationFrame(rulerFrameRef.current);
      rulerFrameRef.current = null;
    }
    rulerRef.current = null;
    setRulerActive(false);
  };

  return {
    range,
    pxPerDay,
    active: rulerActive,
    ready: viewportWidth > 0,
    applyPreset,
    ruler: {
      active: rulerActive,
      onPointerDown: onRulerPointerDown,
      onPointerMove: onRulerPointerMove,
      onPointerUp: onRulerPointerUp,
      onPointerCancel: onRulerPointerCancel,
    },
  };
}
