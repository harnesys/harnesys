export interface ZoomAnchor {
  day: number;
  cursorX: number;
}

export interface PendingScroll {
  px: number;
  target: number;
}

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
