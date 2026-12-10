import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import type { BoardGraph, BoardGraphEdge } from '../model/board-graph';
import type { NodeStuckCounts } from '../model/issue-reasons';
import { BoardDiagramNode, NodeStuckBadges } from './board-diagram-node';
import { EdgeRuleTooltip, type RuleContext, ruleName } from './board-diagram-rule-info';

interface NodeBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface EdgeGeometry {
  edge: BoardGraphEdge;
  path: string;
  chipLeft: number;
  chipTop: number;
}

const BACK_EDGE_DROP = 30;
const PARALLEL_EDGE_OFFSET = 18;

function computeEdges(graph: BoardGraph, boxes: Record<string, NodeBox>): EdgeGeometry[] {
  const slots = new Map<string, number>();
  const result: EdgeGeometry[] = [];
  for (const edge of graph.edges) {
    const from = boxes[edge.fromStatusKey];
    const to = boxes[edge.toStatusKey];
    if (!from || !to) {
      continue;
    }
    const pairKey = `${edge.fromStatusKey}->${edge.toStatusKey}`;
    const slot = slots.get(pairKey) ?? 0;
    slots.set(pairKey, slot + 1);
    if (edge.isBackEdge) {
      const startX = from.left + from.width / 2;
      const startY = from.top + from.height;
      const endX = to.left + to.width / 2;
      const drop = startY + BACK_EDGE_DROP + slot * PARALLEL_EDGE_OFFSET;
      const path = `M ${startX} ${startY} V ${drop} H ${endX} V ${to.top + to.height}`;
      result.push({
        edge,
        path,
        chipLeft: (startX + endX) / 2,
        chipTop: drop,
      });
      continue;
    }
    const startX = from.left + from.width;
    const startY = from.top + from.height / 2 + slot * PARALLEL_EDGE_OFFSET;
    const endX = to.left;
    const endY = to.top + to.height / 2 + slot * PARALLEL_EDGE_OFFSET;
    const midX = (startX + endX) / 2;
    const path = `M ${startX} ${startY} C ${midX} ${startY}, ${midX} ${endY}, ${endX} ${endY}`;
    result.push({ edge, path, chipLeft: midX, chipTop: (startY + endY) / 2 });
  }
  return result;
}

export function BoardDiagramFlow({
  graph,
  context,
  stuckByStatus,
  onNodeOpen,
  onEdgeOpen,
}: {
  graph: BoardGraph;
  context: RuleContext;
  stuckByStatus: ReadonlyMap<string, NodeStuckCounts>;
  onNodeOpen: (statusKey: string) => void;
  onEdgeOpen: (edge: BoardGraphEdge) => void;
}) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const nodeRefs = useRef(new Map<string, HTMLElement>());
  const [boxes, setBoxes] = useState<Record<string, NodeBox>>({});
  const statuses = context.statuses;
  const statusByKey = new Map(statuses.map((status) => [status.key, status] as const));

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) {
      return;
    }
    const measure = () => {
      const rowRect = row.getBoundingClientRect();
      const next: Record<string, NodeBox> = {};
      for (const [key, element] of nodeRefs.current) {
        const rect = element.getBoundingClientRect();
        next[key] = {
          left: rect.left - rowRect.left,
          top: rect.top - rowRect.top,
          width: rect.width,
          height: rect.height,
        };
      }
      setBoxes(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  const edges = computeEdges(graph, boxes);
  return (
    <div className="min-h-0 flex-1 overflow-auto" data-testid="board-diagram-flow">
      <div ref={rowRef} className="relative flex w-fit items-stretch gap-16 px-4 py-4 pb-16">
        {graph.nodes.map((node) => (
          <div
            key={node.status.key}
            ref={(element) => {
              if (element) {
                nodeRefs.current.set(node.status.key, element);
              } else {
                nodeRefs.current.delete(node.status.key);
              }
            }}
          >
            <BoardDiagramNode
              node={node}
              agents={context.agents}
              actors={context.actors}
              departments={context.departments}
              badges={
                <NodeStuckBadges
                  counts={stuckByStatus.get(node.status.key) ?? { stuck: 0, capReached: 0 }}
                />
              }
              onOpen={() => onNodeOpen(node.status.key)}
            />
          </div>
        ))}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
        >
          <defs>
            <marker
              id="board-diagram-arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" className="fill-muted-foreground/50" />
            </marker>
            <marker
              id="board-diagram-arrow-back"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" className="fill-amber-500/70" />
            </marker>
          </defs>
          {edges.map((geometry) => (
            <path
              key={`${geometry.edge.rule.id}-${geometry.edge.toStatusKey}`}
              d={geometry.path}
              fill="none"
              className={cn(
                geometry.edge.isBackEdge
                  ? 'stroke-amber-500/70 [stroke-dasharray:6_4]'
                  : 'stroke-muted-foreground/40',
              )}
              markerEnd={
                geometry.edge.isBackEdge
                  ? 'url(#board-diagram-arrow-back)'
                  : 'url(#board-diagram-arrow)'
              }
            />
          ))}
        </svg>
        {edges.map((geometry) => {
          const fromLabel = statusByKey.get(geometry.edge.fromStatusKey)?.label ?? '';
          const toLabel = statusByKey.get(geometry.edge.toStatusKey)?.label ?? '';
          return (
            <Tooltip key={`${geometry.edge.rule.id}-${geometry.edge.toStatusKey}-chip`}>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    className={cn(
                      'absolute flex -translate-x-1/2 -translate-y-1/2 items-center rounded-full bg-background hover:ring-1 hover:ring-foreground/20',
                      geometry.edge.isBackEdge
                        ? 'rounded-sm border border-amber-500/50 px-1.5 py-px font-medium text-[9px] text-amber-600 uppercase'
                        : 'size-2 border',
                    )}
                    style={{ left: geometry.chipLeft, top: geometry.chipTop }}
                    aria-label={`${ruleName(geometry.edge.rule)}: from ${fromLabel} to ${toLabel}${geometry.edge.isBackEdge ? ' (return)' : ''}. Show rule details.`}
                    data-testid={`board-diagram-edge-${geometry.edge.rule.id}`}
                    onClick={() => onEdgeOpen(geometry.edge)}
                  />
                }
              >
                {geometry.edge.isBackEdge ? 'return' : null}
              </TooltipTrigger>
              <TooltipContent className="flex-col items-start">
                <EdgeRuleTooltip edge={geometry.edge} context={context} />
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}
