import type { IssueRecord } from '@harnesys/studio-shared';
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { buildRange, clampPxPerDay, type RoadmapSettings } from '../../model/roadmap-time';
import {
  anchoredScrollLeft,
  dayAtCursorX,
  fitZoomPlan,
  rulerTargetPx,
  wheelAxisDelta,
  wheelStepPx,
  type ZoomAnchor,
} from './zoom-anchor';

const ZOOM_PERSIST_DELAY_MS = 150;

interface RulerDrag {
  pointerId: number;
  startY: number;
  basePx: number;
  anchor: ZoomAnchor;
}

export interface RoadmapRulerZoom {
  begin: (clientX: number, clientY: number, pointerId: number) => boolean;
  move: (clientY: number, pointerId: number) => void;
  end: (clientY: number, pointerId: number) => void;
  cancel: (pointerId: number) => void;
}

export function useRoadmapZoom({
  scrollRef,
  scheduled,
  now,
  timeZone,
  persistedPxPerDay,
  listWidth,
  onSettingsChange,
}: {
  scrollRef: RefObject<HTMLDivElement | null>;
  scheduled: IssueRecord[];
  now: number;
  timeZone: string;
  persistedPxPerDay: number;
  listWidth: number;
  onSettingsChange: (patch: Partial<RoadmapSettings>) => void;
}) {
  const [pxPerDay, setPxPerDay] = useState(persistedPxPerDay);
  const [viewportWidth, setViewportWidth] = useState(0);
  const timelineViewport = Math.max(0, viewportWidth - listWidth);
  const range = buildRange(scheduled, now, pxPerDay, timelineViewport, timeZone);

  const inputsRef = useRef({ scheduled, now, timeZone, listWidth, onSettingsChange });
  const rangeRef = useRef(range);
  const committedPxRef = useRef(pxPerDay);
  const pendingAnchorRef = useRef<ZoomAnchor | null>(null);
  const wheelDeltaRef = useRef(0);
  const wheelClientXRef = useRef(0);
  const wheelFrameRef = useRef<number | null>(null);
  const rulerRef = useRef<RulerDrag | null>(null);
  const rulerYRef = useRef(0);
  const rulerFrameRef = useRef<number | null>(null);
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gestureActiveRef = useRef(false);

  useLayoutEffect(() => {
    inputsRef.current = { scheduled, now, timeZone, listWidth, onSettingsChange };
    rangeRef.current = range;
    committedPxRef.current = pxPerDay;
    const anchor = pendingAnchorRef.current;
    if (anchor === null) {
      return;
    }
    pendingAnchorRef.current = null;
    const element = scrollRef.current;
    if (element === null) {
      return;
    }
    element.scrollLeft = anchoredScrollLeft(anchor, range, listWidth, element.clientWidth);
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

  const persistValue = (value: number) => {
    if (persistTimerRef.current !== null) {
      clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = null;
    inputsRef.current.onSettingsChange({ pxPerDay: value });
  };

  const persistSoon = () => {
    if (persistTimerRef.current !== null) {
      clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = setTimeout(() => {
      persistTimerRef.current = null;
      gestureActiveRef.current = rulerRef.current !== null;
      inputsRef.current.onSettingsChange({ pxPerDay: committedPxRef.current });
    }, ZOOM_PERSIST_DELAY_MS);
  };

  const applyZoom = (nextPx: number, anchor: ZoomAnchor) => {
    const element = scrollRef.current;
    if (element === null) {
      return;
    }
    const clamped = clampPxPerDay(nextPx);
    const inputs = inputsRef.current;
    if (clamped === committedPxRef.current) {
      const activeRange = rangeRef.current;
      element.scrollLeft = anchoredScrollLeft(
        anchor,
        activeRange,
        inputs.listWidth,
        element.clientWidth,
      );
      return;
    }
    pendingAnchorRef.current = anchor;
    setPxPerDay(clamped);
  };

  const anchorAt = (clientX: number): ZoomAnchor | null => {
    const element = scrollRef.current;
    if (element === null) {
      return null;
    }
    const inputs = inputsRef.current;
    const cursorX = Math.max(inputs.listWidth, clientX - element.getBoundingClientRect().left);
    return {
      day: dayAtCursorX(
        cursorX,
        inputs.listWidth,
        element.scrollLeft,
        rangeRef.current.start,
        committedPxRef.current,
      ),
      cursorX,
    };
  };

  const flushWheel = () => {
    wheelFrameRef.current = null;
    const delta = wheelDeltaRef.current;
    wheelDeltaRef.current = 0;
    if (delta === 0) {
      gestureActiveRef.current = false;
      return;
    }
    const anchor = anchorAt(wheelClientXRef.current);
    if (anchor === null) {
      return;
    }
    applyZoom(wheelStepPx(committedPxRef.current, delta), anchor);
    persistSoon();
  };

  const flushRuler = () => {
    rulerFrameRef.current = null;
    const drag = rulerRef.current;
    if (drag !== null) {
      applyZoom(rulerTargetPx(drag.basePx, drag.startY, rulerYRef.current), drag.anchor);
      persistSoon();
    }
  };

  const cancelRulerFrame = () => {
    if (rulerFrameRef.current !== null) {
      cancelAnimationFrame(rulerFrameRef.current);
    }
    rulerFrameRef.current = null;
  };

  const endRuler = (clientY: number, pointerId: number) => {
    const drag = rulerRef.current;
    if (drag === null || drag.pointerId !== pointerId) {
      return;
    }
    cancelRulerFrame();
    rulerRef.current = null;
    gestureActiveRef.current = false;
    const nextPx = rulerTargetPx(drag.basePx, drag.startY, clientY);
    applyZoom(nextPx, drag.anchor);
    persistValue(nextPx);
  };

  const cancelRuler = (pointerId: number) => {
    const drag = rulerRef.current;
    if (drag === null || drag.pointerId !== pointerId) {
      return;
    }
    cancelRulerFrame();
    rulerRef.current = null;
    gestureActiveRef.current = false;
    applyZoom(drag.basePx, drag.anchor);
    persistValue(drag.basePx);
  };

  useEffect(() => {
    const element = scrollRef.current;
    if (element === null) {
      return;
    }
    const handleWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey || event.altKey)) {
        return;
      }
      event.preventDefault();
      wheelDeltaRef.current += wheelAxisDelta(event, element.clientHeight);
      wheelClientXRef.current = event.clientX;
      gestureActiveRef.current = true;
      if (wheelFrameRef.current === null) {
        wheelFrameRef.current = requestAnimationFrame(flushWheel);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      const drag = rulerRef.current;
      if (event.key !== 'Escape' || drag === null) {
        return;
      }
      event.preventDefault();
      cancelRuler(drag.pointerId);
    };
    element.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      element.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', handleKeyDown);
    };
  });

  useEffect(() => {
    return () => {
      if (wheelFrameRef.current !== null) {
        cancelAnimationFrame(wheelFrameRef.current);
      }
      if (rulerFrameRef.current !== null) {
        cancelAnimationFrame(rulerFrameRef.current);
      }
      if (persistTimerRef.current !== null) {
        clearTimeout(persistTimerRef.current);
        inputsRef.current.onSettingsChange({ pxPerDay: committedPxRef.current });
      }
    };
  }, []);

  const applyAnchored = (nextPx: number, anchor: ZoomAnchor) => {
    cancelRulerFrame();
    rulerRef.current = null;
    gestureActiveRef.current = false;
    const clamped = clampPxPerDay(nextPx);
    applyZoom(clamped, anchor);
    persistValue(clamped);
  };

  const applyPreset = (presetPxPerDay: number) => {
    const nextPx = clampPxPerDay(presetPxPerDay);
    const element = scrollRef.current;
    if (nextPx === committedPxRef.current || element === null) {
      return;
    }
    const inputs = inputsRef.current;
    const cursorX = (element.clientWidth + inputs.listWidth) / 2;
    const day = dayAtCursorX(
      cursorX,
      inputs.listWidth,
      element.scrollLeft,
      rangeRef.current.start,
      committedPxRef.current,
    );
    applyAnchored(nextPx, { day, cursorX });
  };

  const commitAt = (nextPx: number, anchorDay: number, anchorX: number) => {
    applyAnchored(nextPx, { day: anchorDay, cursorX: anchorX });
  };

  const fit = () => {
    const element = scrollRef.current;
    if (element === null) {
      return;
    }
    const inputs = inputsRef.current;
    const viewport = Math.max(0, element.clientWidth - inputs.listWidth);
    const plan = fitZoomPlan(inputs.scheduled, inputs.timeZone, viewport, inputs.now);
    commitAt(plan.pxPerDay, plan.anchorDay, (element.clientWidth + inputs.listWidth) / 2);
  };

  const beginRuler = (clientX: number, clientY: number, pointerId: number): boolean => {
    if (rulerRef.current !== null) {
      return false;
    }
    const anchor = anchorAt(clientX);
    if (anchor === null) {
      return false;
    }
    rulerRef.current = {
      pointerId,
      startY: clientY,
      basePx: committedPxRef.current,
      anchor,
    };
    gestureActiveRef.current = true;
    return true;
  };

  const moveRuler = (clientY: number, pointerId: number) => {
    const drag = rulerRef.current;
    if (drag === null || drag.pointerId !== pointerId) {
      return;
    }
    rulerYRef.current = clientY;
    if (rulerFrameRef.current === null) {
      rulerFrameRef.current = requestAnimationFrame(flushRuler);
    }
  };

  return {
    range,
    pxPerDay,
    ready: viewportWidth > 0,
    applyPreset,
    commitAt,
    fit,
    ruler: {
      begin: beginRuler,
      move: moveRuler,
      end: endRuler,
      cancel: cancelRuler,
    },
    gestureActive: gestureActiveRef,
  };
}
