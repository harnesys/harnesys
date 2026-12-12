import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface RoadmapTickWindow {
  start: number;
  end: number;
}

const FULL_WINDOW: RoadmapTickWindow = {
  start: Number.NEGATIVE_INFINITY,
  end: Number.POSITIVE_INFINITY,
};

interface WindowInputs {
  rangeStart: number;
  pxPerDay: number;
  listWidth: number;
}

function visibleDays(element: HTMLDivElement, inputs: WindowInputs): RoadmapTickWindow {
  const offset = Math.max(0, element.scrollLeft - inputs.listWidth);
  const start = inputs.rangeStart + offset / inputs.pxPerDay;
  return { start, end: start + element.clientWidth / inputs.pxPerDay };
}

function padVisible(visible: RoadmapTickWindow): RoadmapTickWindow {
  const span = visible.end - visible.start;
  return { start: visible.start - span, end: visible.end + span };
}

function paddedWindow(element: HTMLDivElement, inputs: WindowInputs): RoadmapTickWindow {
  return padVisible(visibleDays(element, inputs));
}

export function useRoadmapWindow(
  scrollRef: RefObject<HTMLDivElement | null>,
  rangeStart: number,
  pxPerDay: number,
  listWidth: number,
): RoadmapTickWindow {
  const [tickWindow, setTickWindow] = useState<RoadmapTickWindow | null>(null);
  const inputsRef = useRef<WindowInputs>({ rangeStart, pxPerDay, listWidth });
  const flushRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    inputsRef.current = { rangeStart, pxPerDay, listWidth };
    if (flushRef.current !== null) {
      flushRef.current();
      return;
    }
    const element = scrollRef.current;
    if (element !== null) {
      setTickWindow(paddedWindow(element, inputsRef.current));
    }
  });

  useEffect(() => {
    const element = scrollRef.current;
    if (element === null) {
      return;
    }
    let frame: number | null = null;
    const flush = () => {
      frame = null;
      const visible = visibleDays(element, inputsRef.current);
      setTickWindow((current) => {
        if (current !== null && visible.start >= current.start && visible.end <= current.end) {
          return current;
        }
        return padVisible(visible);
      });
    };
    const schedule = () => {
      if (frame === null) {
        frame = requestAnimationFrame(flush);
      }
    };
    flushRef.current = flush;
    element.addEventListener('scroll', schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    return () => {
      flushRef.current = null;
      element.removeEventListener('scroll', schedule);
      observer.disconnect();
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, [scrollRef]);

  return tickWindow ?? FULL_WINDOW;
}
