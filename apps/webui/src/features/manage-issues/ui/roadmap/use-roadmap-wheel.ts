import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { clampPxPerDay, type RoadmapRange } from '../../model/roadmap-time';
import { dayAtCursorX, type PendingScroll, type ZoomAnchor } from './zoom-anchor';

const WHEEL_ZOOM_SENSITIVITY = 0.0015;
const WHEEL_LINE_HEIGHT_PX = 16;

interface RoadmapWheelZoomInputs {
  scrollRef: RefObject<HTMLDivElement | null>;
  listWidthRef: RefObject<number>;
  pxRef: RefObject<number>;
  rangeRef: RefObject<RoadmapRange>;
  pendingScrollRef: RefObject<PendingScroll | null>;
  applyZoom: (next: number, anchor: ZoomAnchor) => boolean;
  scheduleCommit: (next: number) => void;
}

function wheelAxisDelta(event: WheelEvent, viewportHeight: number): number {
  const vertical = event.deltaY !== 0 && Math.abs(event.deltaY) >= Math.abs(event.deltaX);
  const raw = vertical ? event.deltaY : event.deltaX;
  if (event.deltaMode === 1) {
    return raw * WHEEL_LINE_HEIGHT_PX;
  }
  if (event.deltaMode === 2) {
    return raw * viewportHeight;
  }
  return raw;
}

export function useRoadmapWheelZoom(inputs: RoadmapWheelZoomInputs): void {
  const inputsRef = useRef(inputs);
  useLayoutEffect(() => {
    inputsRef.current = inputs;
  });

  const { scrollRef } = inputs;
  useEffect(() => {
    const element = scrollRef.current;
    if (element === null) {
      return;
    }
    let frame: number | null = null;
    let delta = 0;
    let clientX = 0;

    const flush = () => {
      frame = null;
      const accumulated = delta;
      delta = 0;
      if (accumulated === 0) {
        return;
      }
      const input = inputsRef.current;
      const currentPx = input.pxRef.current;
      const next = clampPxPerDay(currentPx * Math.exp(-accumulated * WHEEL_ZOOM_SENSITIVITY));
      const rect = element.getBoundingClientRect();
      const listWidth = input.listWidthRef.current;
      const cursorX = Math.max(listWidth, clientX - rect.left);
      const anchor: ZoomAnchor = {
        day: dayAtCursorX(
          cursorX,
          listWidth,
          input.pendingScrollRef.current?.target ?? element.scrollLeft,
          input.rangeRef.current.start,
          currentPx,
        ),
        cursorX,
      };
      if (input.applyZoom(next, anchor)) {
        input.scheduleCommit(next);
      }
    };

    const handleWheel = (event: WheelEvent) => {
      const zoomGesture = event.ctrlKey || event.metaKey || event.altKey;
      if (!zoomGesture) {
        return;
      }
      event.preventDefault();
      delta += wheelAxisDelta(event, element.clientHeight);
      clientX = event.clientX;
      if (frame === null) {
        frame = requestAnimationFrame(flush);
      }
    };

    element.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      element.removeEventListener('wheel', handleWheel);
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, [scrollRef]);
}
