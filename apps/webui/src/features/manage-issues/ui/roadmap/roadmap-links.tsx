import { useId } from 'react';
import {
  barLeft,
  barWidth,
  issueSpan,
  ROADMAP_ROW_HEIGHT,
  type RoadmapRange,
  type RoadmapSpan,
} from '../../model/roadmap-time';
import type { RoadmapRowLayout } from '../../model/roadmap-tree';

interface LinkPoint {
  x: number;
  y: number;
}

interface LinkEdge {
  key: string;
  from: LinkPoint;
  to: LinkPoint;
}

function pathFor(from: LinkPoint, to: LinkPoint, height: number): string {
  if (to.x >= from.x) {
    const mid = from.x + (to.x - from.x) / 2;
    return `M ${from.x} ${from.y} C ${mid} ${from.y}, ${mid} ${to.y}, ${to.x} ${to.y}`;
  }
  const outX = from.x + 28;
  const inX = to.x - 28;
  const bottom = Math.min(height - 2, Math.max(from.y, to.y) + 26);
  return `M ${from.x} ${from.y} C ${outX} ${from.y}, ${outX} ${bottom}, ${outX + 20} ${bottom} C ${inX - 20} ${bottom}, ${inX} ${to.y}, ${to.x} ${to.y}`;
}

function buildEdges(rows: RoadmapRowLayout[], range: RoadmapRange, timeZone: string): LinkEdge[] {
  const visible = new Map<string, { row: RoadmapRowLayout; span: RoadmapSpan }>();
  for (const row of rows) {
    const span = issueSpan(row.issue, timeZone);
    if (span !== null) {
      visible.set(row.issue.id, { row, span });
    }
  }
  const seen = new Set<string>();
  const edges: LinkEdge[] = [];
  for (const [issueId, target] of visible) {
    for (const dependency of target.row.issue.dependencies ?? []) {
      if (dependency.type !== 'blocks' || dependency.dependsOnIssueId === issueId) {
        continue;
      }
      const source = visible.get(dependency.dependsOnIssueId);
      if (source === undefined) {
        continue;
      }
      const key = `${dependency.dependsOnIssueId}->${issueId}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      edges.push({
        key,
        from: {
          x:
            barLeft(source.span, range.start, range.pxPerDay) +
            barWidth(source.span, range.pxPerDay),
          y: source.row.top + ROADMAP_ROW_HEIGHT / 2,
        },
        to: {
          x: barLeft(target.span, range.start, range.pxPerDay),
          y: target.row.top + ROADMAP_ROW_HEIGHT / 2,
        },
      });
    }
  }
  return edges;
}

export function RoadmapLinks({
  showLinks,
  rows,
  range,
  timeZone,
  offsetLeft,
  width,
  height,
}: {
  showLinks: boolean;
  rows: RoadmapRowLayout[];
  range: RoadmapRange;
  timeZone: string;
  offsetLeft: number;
  width: number;
  height: number;
}) {
  const instanceId = useId().replaceAll(':', '');
  if (!showLinks) {
    return null;
  }
  const markerId = `roadmap-link-arrow-${instanceId}`;
  const edges = buildEdges(rows, range, timeZone);
  if (edges.length === 0) {
    return null;
  }
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute top-0"
      style={{ left: offsetLeft, width, height }}
      viewBox={`0 0 ${width} ${height}`}
    >
      <defs>
        <marker
          id={markerId}
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M 0 0 L 8 4 L 0 8 z" fill="var(--destructive)" opacity="0.45" />
        </marker>
      </defs>
      {edges.map((edge) => (
        <path
          key={edge.key}
          d={pathFor(edge.from, edge.to, height)}
          fill="none"
          stroke="var(--destructive)"
          strokeOpacity="0.45"
          strokeWidth="1.2"
          markerEnd={`url(#${markerId})`}
        />
      ))}
    </svg>
  );
}
