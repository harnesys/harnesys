import { describe, expect, test } from 'bun:test';
import {
  computeRunGraphBounds,
  computeRunGraphViewport,
  focusRunGraphViewportOnRect,
  RUN_GRAPH_READABLE_MIN_ZOOM,
  type RunGraphViewportRect,
} from './run-viewport';

describe('run graph viewport math', () => {
  test('computes bounds across node rects and ignores invalid input', () => {
    const rects: RunGraphViewportRect[] = [
      { x: 40, y: 40, width: 240, height: 110 },
      { x: 376, y: 264, width: 240, height: 88 },
      { x: Number.NaN, y: 0, width: 240, height: 88 },
      { x: 10, y: 10, width: -1, height: 10 },
    ];
    expect(computeRunGraphBounds(rects)).toEqual({ x: 40, y: 40, width: 576, height: 312 });
    expect(computeRunGraphBounds([])).toBeNull();
  });

  test('large long LR graph keeps readable zoom and centers on the focus node', () => {
    // The reported run has a ~7408×533.5 dagre bounds; fitting it into a
    // 1000×700 canvas would need zoom ~0.126, unreadable for node text.
    const bounds: RunGraphViewportRect = { x: 40, y: 40, width: 7408, height: 533.5 };
    const container = { width: 1000, height: 700 };
    const focus = { x: 5200, y: 320 };
    const viewport = computeRunGraphViewport({ bounds, container, focus });
    expect(viewport.zoom).toBe(RUN_GRAPH_READABLE_MIN_ZOOM);
    expect(viewport.zoom).toBeGreaterThanOrEqual(0.55);
    expect(focus.x * viewport.zoom + viewport.x).toBeCloseTo(container.width / 2, 5);
    expect(focus.y * viewport.zoom + viewport.y).toBeCloseTo(container.height / 2, 5);
  });

  test('large graph without a focus node centers the graph bounds', () => {
    const bounds: RunGraphViewportRect = { x: 40, y: 40, width: 7408, height: 533.5 };
    const container = { width: 1000, height: 700 };
    const viewport = computeRunGraphViewport({ bounds, container, focus: null });
    expect(viewport.zoom).toBe(RUN_GRAPH_READABLE_MIN_ZOOM);
    const centerX = bounds.x + bounds.width / 2;
    const centerY = bounds.y + bounds.height / 2;
    expect(centerX * viewport.zoom + viewport.x).toBeCloseTo(container.width / 2, 5);
    expect(centerY * viewport.zoom + viewport.y).toBeCloseTo(container.height / 2, 5);
  });

  test('small graph fits entirely at a zoom capped by maxZoom', () => {
    const bounds: RunGraphViewportRect = { x: 40, y: 40, width: 400, height: 200 };
    const container = { width: 1000, height: 700 };
    const viewport = computeRunGraphViewport({ bounds, container });
    expect(viewport.zoom).toBe(1.5);
    // Whole graph stays inside the viewport with padding.
    expect(bounds.x * viewport.zoom + viewport.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(0);
    expect((bounds.x + bounds.width) * viewport.zoom + viewport.x).toBeLessThanOrEqual(
      container.width,
    );
    expect((bounds.y + bounds.height) * viewport.zoom + viewport.y).toBeLessThanOrEqual(
      container.height,
    );
  });

  test('medium graph that fits above the readable threshold fits the whole graph', () => {
    const bounds: RunGraphViewportRect = { x: 0, y: 0, width: 1500, height: 400 };
    const container = { width: 1000, height: 700 };
    const viewport = computeRunGraphViewport({ bounds, container });
    // Available width is 1000 - 64 = 936 → zoom 0.624, still readable.
    expect(viewport.zoom).toBeCloseTo(0.624, 5);
    expect(viewport.zoom).toBeGreaterThanOrEqual(RUN_GRAPH_READABLE_MIN_ZOOM);
    expect((bounds.x + bounds.width) * viewport.zoom + viewport.x).toBeCloseTo(968, 5);
    expect(bounds.y * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(0);
  });

  test('graph just below the readable threshold switches to readable focus view', () => {
    const bounds: RunGraphViewportRect = { x: 0, y: 0, width: 2000, height: 600 };
    const container = { width: 1000, height: 700 };
    const focus = { x: 1500, y: 300 };
    const viewport = computeRunGraphViewport({ bounds, container, focus });
    expect(viewport.zoom).toBe(RUN_GRAPH_READABLE_MIN_ZOOM);
    expect(focus.x * viewport.zoom + viewport.x).toBeCloseTo(500, 5);
    expect(focus.y * viewport.zoom + viewport.y).toBeCloseTo(350, 5);
  });

  test('empty container returns a finite fallback viewport', () => {
    const viewport = computeRunGraphViewport({
      bounds: { x: 0, y: 0, width: 400, height: 200 },
      container: { width: 0, height: 0 },
    });
    expect(viewport).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  test('focus view raises a zoomed-out camera to readable and centers the node', () => {
    const rect: RunGraphViewportRect = { x: 1000, y: 300, width: 240, height: 110 };
    const container = { width: 1000, height: 700 };
    const fromFar = focusRunGraphViewportOnRect(rect, container, 0.25);
    expect(fromFar.zoom).toBe(RUN_GRAPH_READABLE_MIN_ZOOM);
    expect((rect.x + rect.width / 2) * fromFar.zoom + fromFar.x).toBeCloseTo(500, 5);
    expect((rect.y + rect.height / 2) * fromFar.zoom + fromFar.y).toBeCloseTo(350, 5);

    const fromClose = focusRunGraphViewportOnRect(rect, container, 1.2);
    expect(fromClose.zoom).toBe(1.2);
    expect((rect.x + rect.width / 2) * fromClose.zoom + fromClose.x).toBeCloseTo(500, 5);
  });
});
