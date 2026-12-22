import type { AgentGraph } from '@harnesys/studio-shared';
import { SquarePenIcon } from 'lucide-react';
import { type RefObject, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Agent } from '@/entities/agent';
import type { GraphTraceRun, GraphTraceStep } from '../model/graph-trace';
import {
  type TraceGraphBounds,
  traceEdgeGeometry,
  traceGraphBounds,
} from '../model/graph-trace-layout';
import {
  clampMapHeight,
  loadMapHeight,
  MapResizeHandle,
  saveMapHeight,
} from './graph-trace-map-resize';
import { TraceGraphNodeCard } from './graph-trace-node-card';

function useViewSize(ref: RefObject<HTMLDivElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const update = (width: number, height: number) => {
      setSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };
    update(element.clientWidth, element.clientHeight);
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        update(rect.width, rect.height);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

function edgeStrokeClass(active: boolean, used: boolean): string {
  if (active) {
    return 'stroke-sidebar-ring';
  }
  if (used) {
    return 'stroke-sidebar-ring/60';
  }
  return 'stroke-muted-foreground/45';
}

function TraceEdgeLayer({
  graph,
  bounds,
  usedEdges,
  activeEdgeKey,
  markerId,
  markerActiveId,
}: {
  graph: AgentGraph;
  bounds: TraceGraphBounds;
  usedEdges: Set<string>;
  activeEdgeKey: string | undefined;
  markerId: string;
  markerActiveId: string;
}) {
  const edges = useMemo(
    () =>
      graph.edges.map((edge, index) => ({
        edge,
        key: `${edge.from}>${edge.to}`,
        index,
        geometry: traceEdgeGeometry(edge, bounds.positions, bounds),
      })),
    [graph.edges, bounds],
  );
  return (
    <>
      {edges.map(({ key, index, geometry, edge }) => {
        if (!geometry) {
          return null;
        }
        const isActive = key === activeEdgeKey;
        const isUsed = usedEdges.has(key);
        const dashed = geometry.dashed && !isActive && !isUsed;
        const markerEnd = isActive || isUsed ? `url(#${markerActiveId})` : `url(#${markerId})`;
        return (
          <path
            key={`${key}-${index}`}
            d={geometry.d}
            fill="none"
            vectorEffect="non-scaling-stroke"
            className={edgeStrokeClass(isActive, isUsed)}
            strokeWidth={isActive ? 2.4 : 1.4}
            strokeDasharray={dashed ? '5 4' : undefined}
            markerEnd={markerEnd}
          >
            <title>{`${edge.from} → ${edge.to}${edge.when ? ` when ${edge.when}` : ''}`}</title>
          </path>
        );
      })}
    </>
  );
}

export function TraceGraphMap({
  agent,
  run,
  activeStep,
  onSelectNode,
  onOpenEditor,
}: {
  agent: Agent;
  run: GraphTraceRun;
  activeStep: GraphTraceStep | undefined;
  onSelectNode: (nodeId: string) => void;
  onOpenEditor?: () => void;
}) {
  const graph = agent.graph;
  const [height, setHeight] = useState(loadMapHeight);
  const viewRef = useRef<HTMLDivElement>(null);
  const viewSize = useViewSize(viewRef);
  const uid = useId().replace(/:/g, '');
  const markerId = `${uid}-trace-arrow`;
  const markerActiveId = `${uid}-trace-arrow-active`;

  const bounds = useMemo(() => traceGraphBounds(graph), [graph]);
  const scale =
    bounds.width > 0 && viewSize.width > 0 && viewSize.height > 0
      ? Math.min((viewSize.width - 10) / bounds.width, (viewSize.height - 10) / bounds.height, 1.35)
      : 1;

  const nodeSteps = useMemo(() => {
    const map = new Map<string, GraphTraceStep>();
    for (const step of run.steps) {
      map.set(step.nodeId, step);
    }
    if (activeStep) {
      map.set(activeStep.nodeId, activeStep);
    }
    return map;
  }, [run.steps, activeStep]);

  const usedEdges = useMemo(() => {
    const used = new Set<string>();
    for (const step of run.steps) {
      if (step.edge) {
        used.add(`${step.nodeId}>${step.edge.toNodeId}`);
      }
    }
    return used;
  }, [run.steps]);

  const activeEdgeKey = activeStep?.edge
    ? `${activeStep.nodeId}>${activeStep.edge.toNodeId}`
    : undefined;
  const activeEdge = activeEdgeKey
    ? graph.edges.find((edge) => `${edge.from}>${edge.to}` === activeEdgeKey)
    : undefined;
  const activeEdgeGeometry = activeEdge
    ? traceEdgeGeometry(activeEdge, bounds.positions, bounds)
    : null;

  const commitHeight = (next: number) => {
    const clamped = clampMapHeight(next);
    setHeight(clamped);
    saveMapHeight(clamped);
  };

  if (Object.keys(graph.nodes).length === 0 || bounds.width <= 0) {
    return null;
  }

  return (
    <div
      className="relative overflow-hidden rounded-lg border border-border/60 bg-muted/10"
      style={{ height }}
      data-testid="graph-trace-map"
    >
      <div ref={viewRef} className="absolute inset-0 overflow-hidden">
        <div
          className="absolute top-1/2 left-1/2"
          style={{
            width: bounds.width,
            height: bounds.height,
            transform: `translate(-50%, -50%) scale(${scale})`,
          }}
        >
          <svg
            width={bounds.width}
            height={bounds.height}
            viewBox={`0 0 ${bounds.width} ${bounds.height}`}
            className="pointer-events-none absolute inset-0 overflow-visible"
            aria-hidden
          >
            <defs>
              <marker
                id={markerId}
                markerWidth="6"
                markerHeight="6"
                refX="5"
                refY="3"
                orient="auto"
              >
                <path d="M 0 0 L 6 3 L 0 6 z" className="fill-muted-foreground/70" />
              </marker>
              <marker
                id={markerActiveId}
                markerWidth="6"
                markerHeight="6"
                refX="5"
                refY="3"
                orient="auto"
              >
                <path d="M 0 0 L 6 3 L 0 6 z" className="fill-sidebar-ring" />
              </marker>
            </defs>
            <TraceEdgeLayer
              graph={graph}
              bounds={bounds}
              usedEdges={usedEdges}
              activeEdgeKey={activeEdgeKey}
              markerId={markerId}
              markerActiveId={markerActiveId}
            />
          </svg>
          {Object.entries(graph.nodes).map(([id, node]) => {
            const position = bounds.positions[id];
            if (!position) {
              return null;
            }
            return (
              <TraceGraphNodeCard
                key={id}
                id={id}
                nodeType={node.type}
                position={position}
                step={nodeSteps.get(id)}
                active={activeStep?.nodeId === id}
                onSelect={() => onSelectNode(id)}
              />
            );
          })}
          {activeEdge?.when && activeEdgeGeometry ? (
            <span
              className="pointer-events-none absolute max-w-44 -translate-x-1/2 -translate-y-1/2 truncate rounded bg-popover px-1 py-0.5 font-mono text-[10px] text-sidebar-ring ring-1 ring-sidebar-ring/50"
              style={{ left: activeEdgeGeometry.labelX, top: activeEdgeGeometry.labelY }}
              title={activeEdge.when}
            >
              {activeEdge.when}
            </span>
          ) : null}
        </div>
      </div>
      {onOpenEditor ? (
        <button
          type="button"
          title="Open graph editor"
          aria-label="Open graph editor"
          data-testid="graph-trace-open-editor"
          onClick={onOpenEditor}
          className="absolute top-1.5 right-1.5 z-20 flex size-6 items-center justify-center rounded-md border border-border/70 bg-popover/90 text-muted-foreground shadow-sm transition-colors hover:border-border hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <SquarePenIcon className="size-3.5" />
        </button>
      ) : null}
      <MapResizeHandle height={height} onChange={setHeight} onCommit={commitHeight} />
    </div>
  );
}
