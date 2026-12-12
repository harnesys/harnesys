export interface ZoomAnchor {
  day: number;
  cursorX: number;
}

import type { IssueRecord } from '@harnesys/studio-shared';
import {
  clampPxPerDay,
  DEFAULT_ROADMAP_PX_PER_DAY,
  issueSpan,
  type RoadmapRange,
} from '../../model/roadmap-time';

export interface ZoomAnchorPlacement {
  anchorDay: number;
  cursorX: number;
  listWidth: number;
  rangeStart: number;
  pxPerDay: number;
  maxScroll?: number;
}

export function dayAtCursorX(
  cursorX: number,
  listWidth: number,
  scrollLeft: number,
  rangeStart: number,
  pxPerDay: number,
): number {
  return rangeStart + (cursorX - listWidth + scrollLeft) / pxPerDay;
}

export function anchorScrollLeft({
  anchorDay,
  cursorX,
  listWidth,
  rangeStart,
  pxPerDay,
  maxScroll = Number.POSITIVE_INFINITY,
}: ZoomAnchorPlacement): number {
  const raw = listWidth + (anchorDay - rangeStart) * pxPerDay - cursorX;
  return Math.min(maxScroll, Math.max(0, raw));
}

export function anchoredScrollLeft(
  anchor: ZoomAnchor,
  range: RoadmapRange,
  listWidth: number,
  clientWidth: number,
): number {
  const contentWidth = listWidth + (range.end - range.start) * range.pxPerDay;
  return anchorScrollLeft({
    anchorDay: anchor.day,
    cursorX: anchor.cursorX,
    listWidth,
    rangeStart: range.start,
    pxPerDay: range.pxPerDay,
    maxScroll: Math.max(0, contentWidth - clientWidth),
  });
}

export interface ZoomFit {
  pxPerDay: number;
  anchorDay: number;
}

export function fitZoomPlan(
  scheduled: IssueRecord[],
  timeZone: string,
  viewportPx: number,
  fallbackDay: number,
): ZoomFit {
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const issue of scheduled) {
    const span = issueSpan(issue, timeZone);
    if (span !== null) {
      first = Math.min(first, span.start);
      last = Math.max(last, span.end);
    }
  }
  const spanDays = last - first;
  const fit = viewportPx > 0 ? clampPxPerDay(viewportPx / spanDays) : DEFAULT_ROADMAP_PX_PER_DAY;
  return {
    pxPerDay: spanDays > 0 ? fit : DEFAULT_ROADMAP_PX_PER_DAY,
    anchorDay: spanDays > 0 ? (first + last) / 2 : fallbackDay,
  };
}

export const WHEEL_STEP_FACTOR = 1.12;
const WHEEL_LINE_HEIGHT_PX = 16;

export function wheelAxisDelta(event: WheelEvent, viewportHeight: number): number {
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

export function wheelStepPx(pxPerDay: number, delta: number): number {
  const factor = delta < 0 ? WHEEL_STEP_FACTOR : 1 / WHEEL_STEP_FACTOR;
  return clampPxPerDay(pxPerDay * factor);
}

export function rulerTargetPx(basePx: number, startY: number, clientY: number): number {
  return clampPxPerDay(basePx * Math.exp((clientY - startY) * 0.004));
}
