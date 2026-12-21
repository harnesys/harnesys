import { type OnMoveStart, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  estimateWorkflowNodeSize,
  type WorkflowCanvasEdge,
  type WorkflowCanvasNode,
  WorkflowFlowCanvas,
} from '@/features/workflows/common';
import type { RunActiveNode } from '../model/run-active-node';
import {
  computeRunGraphBounds,
  computeRunGraphViewport,
  focusRunGraphViewportOnRect,
  RUN_GRAPH_MAX_ZOOM,
  RUN_GRAPH_MIN_ZOOM,
  type RunGraphViewport,
  type RunGraphViewportRect,
  type RunGraphViewportSize,
} from '../model/run-viewport';
import { RunGraphToolbar } from './run-graph-toolbar';

export interface RunGraphCanvasProps {
  nodes: readonly WorkflowCanvasNode[];
  edges: readonly WorkflowCanvasEdge[];
  activeNode: RunActiveNode | null;
  activeNodeLabel: string | null;
  onNodeClick: (nodeId: string) => void;
  onNodeDoubleClick: (node: WorkflowCanvasNode) => void;
  onPaneClick: () => void;
}

interface NodeViewportRect {
  id: string;
  rect: RunGraphViewportRect;
}

function viewportRectsOf(nodes: readonly WorkflowCanvasNode[]): NodeViewportRect[] {
  return nodes.map((node) => {
    const fallback = estimateWorkflowNodeSize(node.data.node);
    const width = node.measured?.width ?? node.width ?? fallback.width;
    const height = node.measured?.height ?? node.height ?? fallback.height;
    return {
      id: node.id,
      rect: { x: node.position.x, y: node.position.y, width, height },
    };
  });
}

export function RunGraphCanvas(props: RunGraphCanvasProps) {
  return (
    <ReactFlowProvider>
      <RunGraphCanvasInner {...props} />
    </ReactFlowProvider>
  );
}

function RunGraphCanvasInner({
  nodes,
  edges,
  activeNode,
  activeNodeLabel,
  onNodeClick,
  onNodeDoubleClick,
  onPaneClick,
}: RunGraphCanvasProps) {
  const flow = useReactFlow<WorkflowCanvasNode, WorkflowCanvasEdge>();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<RunGraphViewportSize>({ width: 0, height: 0 });
  const [ready, setReady] = useState(false);
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const activeRef = useRef(activeNode);
  activeRef.current = activeNode;
  const userInteractedRef = useRef(false);
  const initializedRef = useRef(false);
  const lastAutoFocusedActiveRef = useRef<string | null>(null);
  const previousSizeRef = useRef<RunGraphViewportSize>({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const element = wrapperRef.current;
    if (element === null) {
      return;
    }
    const measure = () => {
      const rect = element.getBoundingClientRect();
      const next = { width: Math.round(rect.width), height: Math.round(rect.height) };
      setSize((previous) =>
        previous.width === next.width && previous.height === next.height ? previous : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const applyViewport = useCallback(
    (next: RunGraphViewport, duration = 0) => {
      void flow.setViewport(next, duration > 0 ? { duration } : undefined);
    },
    [flow],
  );

  const applyCamera = useCallback(
    (mode: 'readable-fit' | 'focus-active', duration = 0): boolean => {
      const container = sizeRef.current;
      if (container.width <= 0 || container.height <= 0) {
        return false;
      }
      const rects = viewportRectsOf(nodesRef.current);
      const bounds = computeRunGraphBounds(rects.map((entry) => entry.rect));
      if (bounds === null) {
        return false;
      }
      const activeId = activeRef.current?.nodeId ?? null;
      const activeRect =
        activeId === null ? undefined : rects.find((entry) => entry.id === activeId)?.rect;
      if (mode === 'focus-active' && activeRect !== undefined) {
        applyViewport(
          focusRunGraphViewportOnRect(activeRect, container, flow.getViewport().zoom, {
            minZoom: RUN_GRAPH_MIN_ZOOM,
            maxZoom: RUN_GRAPH_MAX_ZOOM,
          }),
          duration,
        );
        return true;
      }
      const focus =
        activeRect === undefined
          ? null
          : { x: activeRect.x + activeRect.width / 2, y: activeRect.y + activeRect.height / 2 };
      applyViewport(
        computeRunGraphViewport({
          bounds,
          container,
          focus,
          options: { minZoom: RUN_GRAPH_MIN_ZOOM, maxZoom: RUN_GRAPH_MAX_ZOOM },
        }),
        duration,
      );
      return true;
    },
    [applyViewport, flow],
  );

  // Initial viewport uses the known layout positions as soon as the container
  // is measured, so it does not depend on React Flow's measurement lifecycle.
  const hasNodes = nodes.length > 0;
  useEffect(() => {
    const container = size;
    if (!hasNodes || container.width <= 0 || container.height <= 0) {
      return;
    }
    if (!initializedRef.current) {
      initializedRef.current = true;
      lastAutoFocusedActiveRef.current = activeRef.current?.nodeId ?? null;
      previousSizeRef.current = container;
      setReady(true);
      applyCamera('readable-fit', 0);
      const frame = requestAnimationFrame(() => {
        applyCamera('readable-fit', 0);
      });
      return () => cancelAnimationFrame(frame);
    }
    const previous = previousSizeRef.current;
    if (previous.width === container.width && previous.height === container.height) {
      return;
    }
    previousSizeRef.current = container;
    if (!userInteractedRef.current) {
      applyCamera('readable-fit', 0);
    }
  }, [hasNodes, size, applyCamera]);

  // Live step updates keep the camera still unless the active node itself
  // changes while the user has not manually panned/zoomed the canvas.
  const activeNodeId = activeNode?.nodeId ?? null;
  useEffect(() => {
    if (!initializedRef.current) {
      return;
    }
    if (activeNodeId === lastAutoFocusedActiveRef.current) {
      return;
    }
    lastAutoFocusedActiveRef.current = activeNodeId;
    if (activeNodeId === null || userInteractedRef.current) {
      return;
    }
    applyCamera('readable-fit', 220);
  }, [activeNodeId, applyCamera]);

  const handleMoveStart = useCallback<OnMoveStart>((event) => {
    // Programmatic setViewport/auto-focus emits a null source event.
    if (event !== null) {
      userInteractedRef.current = true;
    }
  }, []);

  const handleFit = useCallback(() => {
    userInteractedRef.current = true;
    applyCamera('readable-fit', 200);
  }, [applyCamera]);

  const handleFocusActive = useCallback(() => {
    userInteractedRef.current = true;
    applyCamera('focus-active', 220);
  }, [applyCamera]);

  const handleZoomIn = useCallback(() => {
    userInteractedRef.current = true;
    void flow.zoomIn({ duration: 160 });
  }, [flow]);

  const handleZoomOut = useCallback(() => {
    userInteractedRef.current = true;
    void flow.zoomOut({ duration: 160 });
  }, [flow]);

  return (
    <div
      ref={wrapperRef}
      className="relative min-h-0 min-w-0 flex-1"
      data-testid="run-graph-viewport"
    >
      <WorkflowFlowCanvas
        className="absolute inset-0 h-full w-full"
        nodes={nodes}
        edges={edges}
        readOnly
        fitView={false}
        minZoom={RUN_GRAPH_MIN_ZOOM}
        maxZoom={RUN_GRAPH_MAX_ZOOM}
        testId="run-graph-canvas"
        onMoveStart={handleMoveStart}
        onNodeClick={(node) => onNodeClick(node.id)}
        onNodeDoubleClick={(node) => onNodeDoubleClick(node)}
        onPaneClick={onPaneClick}
      >
        <RunGraphToolbar
          activeNode={activeNode}
          activeNodeLabel={activeNodeLabel}
          ready={ready}
          onFit={handleFit}
          onFocusActive={handleFocusActive}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
        />
        <div
          className="nodrag nopan pointer-events-none absolute bottom-2 left-2 z-10 hidden rounded-md border border-border/60 bg-background/85 px-1.5 py-0.5 text-[10px] text-muted-foreground shadow-xs sm:block"
          data-testid="run-graph-nav-hint"
        >
          Drag to pan · Scroll to zoom
        </div>
      </WorkflowFlowCanvas>
    </div>
  );
}
