/**
 * Pure viewport math for the live run graph.
 *
 * The live graph must open at a readable zoom even for long LR graphs where
 * dagre produces thousands of flow units. Fitting such a graph into the
 * container would drop the zoom toward 0.15 (or hit the canvas minZoom) and
 * shrink node text into an unreadable strip. Instead:
 * - if the whole graph fits at or above the readable threshold, fit it;
 * - otherwise keep the readable threshold and center on the focus node
 *   (active node, falling back to the graph center) so the user can pan/zoom.
 */

export interface RunGraphViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RunGraphViewportSize {
  width: number;
  height: number;
}

export interface RunGraphViewportPoint {
  x: number;
  y: number;
}

export interface RunGraphViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface RunGraphViewportOptions {
  /** Screen-space padding kept around a full-graph fit, in px. */
  padding?: number;
  /** Lowest zoom the initial/Fit view will choose. */
  readableMinZoom?: number;
  /** Canvas zoom bounds (manual wheel/buttons may still go to minZoom). */
  minZoom?: number;
  maxZoom?: number;
}

export const RUN_GRAPH_MIN_ZOOM = 0.2;
export const RUN_GRAPH_MAX_ZOOM = 1.5;
export const RUN_GRAPH_READABLE_MIN_ZOOM = 0.55;
export const RUN_GRAPH_VIEWPORT_PADDING = 32;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function centerRunGraphViewport(
  point: RunGraphViewportPoint,
  container: RunGraphViewportSize,
  zoom: number,
): RunGraphViewport {
  return {
    x: container.width / 2 - point.x * zoom,
    y: container.height / 2 - point.y * zoom,
    zoom,
  };
}

export function computeRunGraphBounds(
  rects: readonly RunGraphViewportRect[],
): RunGraphViewportRect | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let found = false;
  for (const rect of rects) {
    if (
      !Number.isFinite(rect.x) ||
      !Number.isFinite(rect.y) ||
      !Number.isFinite(rect.width) ||
      !Number.isFinite(rect.height) ||
      rect.width < 0 ||
      rect.height < 0
    ) {
      continue;
    }
    found = true;
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  }
  if (!found) {
    return null;
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

export function computeRunGraphViewport(input: {
  bounds: RunGraphViewportRect | null;
  container: RunGraphViewportSize;
  /** Flow-space point to keep centered when the graph is too large to fit. */
  focus?: RunGraphViewportPoint | null;
  options?: RunGraphViewportOptions;
}): RunGraphViewport {
  const { bounds, container } = input;
  const options = input.options ?? {};
  const padding = Math.max(0, options.padding ?? RUN_GRAPH_VIEWPORT_PADDING);
  const readableMinZoom = options.readableMinZoom ?? RUN_GRAPH_READABLE_MIN_ZOOM;
  const minZoom = Math.max(0.01, options.minZoom ?? RUN_GRAPH_MIN_ZOOM);
  const maxZoom = Math.max(minZoom, options.maxZoom ?? RUN_GRAPH_MAX_ZOOM);
  if (
    bounds === null ||
    !Number.isFinite(container.width) ||
    !Number.isFinite(container.height) ||
    container.width <= 0 ||
    container.height <= 0
  ) {
    return { x: 0, y: 0, zoom: clamp(1, minZoom, maxZoom) };
  }
  const availableWidth = Math.max(1, container.width - padding * 2);
  const availableHeight = Math.max(1, container.height - padding * 2);
  const boundsWidth = Math.max(bounds.width, 1);
  const boundsHeight = Math.max(bounds.height, 1);
  const rawFitZoom = Math.min(availableWidth / boundsWidth, availableHeight / boundsHeight);
  const readable = clamp(readableMinZoom, minZoom, maxZoom);
  if (rawFitZoom >= readable) {
    const zoom = clamp(rawFitZoom, readable, maxZoom);
    return centerRunGraphViewport(
      { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 },
      container,
      zoom,
    );
  }
  const zoom = readable;
  const focus = input.focus ?? {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };
  return centerRunGraphViewport(focus, container, zoom);
}

/** Centers a node while keeping the current zoom as long as it is readable. */
export function focusRunGraphViewportOnRect(
  rect: RunGraphViewportRect,
  container: RunGraphViewportSize,
  currentZoom: number | undefined,
  options: RunGraphViewportOptions = {},
): RunGraphViewport {
  const minZoom = Math.max(0.01, options.minZoom ?? RUN_GRAPH_MIN_ZOOM);
  const maxZoom = Math.max(minZoom, options.maxZoom ?? RUN_GRAPH_MAX_ZOOM);
  const readable = clamp(options.readableMinZoom ?? RUN_GRAPH_READABLE_MIN_ZOOM, minZoom, maxZoom);
  const requested = currentZoom ?? readable;
  const zoom = clamp(Math.max(requested, readable), minZoom, maxZoom);
  return centerRunGraphViewport(
    { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
    container,
    zoom,
  );
}
