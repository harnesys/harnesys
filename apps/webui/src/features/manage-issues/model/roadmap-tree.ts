import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { sortedStatuses } from './board-columns';
import {
  issueSpan,
  ROADMAP_LANE_HEADER_HEIGHT,
  ROADMAP_ROW_HEIGHT,
  type RoadmapGroupBy,
  sortByIssueSpan,
} from './roadmap-time';

export interface RoadmapRow {
  issue: IssueRecord;
  depth: number;
  hasChildren: boolean;
  descendantCount: number;
}

export interface RoadmapLane {
  key: string;
  label: string;
  rows: RoadmapRow[];
}

export interface RoadmapRowLayout extends RoadmapRow {
  top: number;
}

export interface RoadmapLaneLayout {
  key: string;
  label: string;
  headerTop: number | null;
  rows: RoadmapRowLayout[];
}

export interface RoadmapLayout {
  lanes: RoadmapLaneLayout[];
  rows: RoadmapRowLayout[];
  height: number;
}

const UNASSIGNED_KEY = '__unassigned';
const TREE_LANE_KEY = 'tree';

function flatRow(issue: IssueRecord): RoadmapRow {
  return { issue, depth: 0, hasChildren: false, descendantCount: 0 };
}

function assignDescendantCounts(rows: RoadmapRow[]): void {
  for (let start = 0; start < rows.length; start += 1) {
    const row = rows.at(start);
    if (row === undefined) {
      continue;
    }
    let end = start + 1;
    while (end < rows.length && (rows.at(end)?.depth ?? 0) > row.depth) {
      end += 1;
    }
    row.descendantCount = end - start - 1;
  }
}

export function buildTreeRows(universe: IssueRecord[], timeZone: string): RoadmapRow[] {
  const byId = new Map(universe.map((issue) => [issue.id, issue]));
  const included = new Set<string>();
  for (const issue of universe) {
    if (issueSpan(issue, timeZone) === null) {
      continue;
    }
    let cursor: IssueRecord | undefined = issue;
    while (cursor !== undefined && !included.has(cursor.id)) {
      included.add(cursor.id);
      cursor = cursor.parentIssueId === null ? undefined : byId.get(cursor.parentIssueId);
    }
  }
  const children = new Map<string, IssueRecord[]>();
  const roots: IssueRecord[] = [];
  for (const issue of universe) {
    if (!included.has(issue.id)) {
      continue;
    }
    const parent = issue.parentIssueId === null ? undefined : byId.get(issue.parentIssueId);
    if (parent === undefined || parent.id === issue.id || !included.has(parent.id)) {
      roots.push(issue);
      continue;
    }
    const bucket = children.get(parent.id);
    if (bucket === undefined) {
      children.set(parent.id, [issue]);
    } else {
      bucket.push(issue);
    }
  }
  const rows: RoadmapRow[] = [];
  const walked = new Set<string>();
  const visit = (issue: IssueRecord, depth: number): void => {
    if (walked.has(issue.id)) {
      return;
    }
    walked.add(issue.id);
    const kids = sortByIssueSpan(children.get(issue.id) ?? [], timeZone);
    rows.push({
      issue,
      depth,
      hasChildren: kids.length > 0,
      descendantCount: 0,
    });
    for (const kid of kids) {
      visit(kid, depth + 1);
    }
  };
  for (const root of sortByIssueSpan(roots, timeZone)) {
    visit(root, 0);
  }
  const orphans = sortByIssueSpan(
    universe.filter((issue) => included.has(issue.id) && !walked.has(issue.id)),
    timeZone,
  );
  for (const orphan of orphans) {
    visit(orphan, 0);
  }
  assignDescendantCounts(rows);
  return rows;
}

export function filterCollapsedRows(
  rows: RoadmapRow[],
  collapsed: ReadonlySet<string>,
): RoadmapRow[] {
  if (collapsed.size === 0) {
    return rows;
  }
  const visible: RoadmapRow[] = [];
  const collapsedDepths: number[] = [];
  for (const row of rows) {
    while (collapsedDepths.length > 0 && collapsedDepths[collapsedDepths.length - 1] >= row.depth) {
      collapsedDepths.pop();
    }
    if (collapsedDepths.length > 0) {
      continue;
    }
    visible.push(row);
    if (row.hasChildren && collapsed.has(row.issue.id)) {
      collapsedDepths.push(row.depth);
    }
  }
  return visible;
}

export function treeContextIssueIds(
  rows: readonly RoadmapRow[],
  groupBy: RoadmapGroupBy,
  timeZone: string,
): ReadonlySet<string> {
  if (groupBy !== 'tree') {
    return new Set<string>();
  }
  const ids = new Set<string>();
  for (const row of rows) {
    if (issueSpan(row.issue, timeZone) === null) {
      ids.add(row.issue.id);
    }
  }
  return ids;
}

function statusLanes(
  issues: IssueRecord[],
  statuses: BoardStatus[],
  timeZone: string,
): RoadmapLane[] {
  const grouped = new Map<string, IssueRecord[]>();
  for (const issue of issues) {
    const laneIssues = grouped.get(issue.statusKey);
    if (laneIssues === undefined) {
      grouped.set(issue.statusKey, [issue]);
      continue;
    }
    laneIssues.push(issue);
  }
  const lanes: RoadmapLane[] = [];
  for (const status of sortedStatuses(statuses)) {
    const laneIssues = grouped.get(status.key);
    if (laneIssues === undefined) {
      continue;
    }
    grouped.delete(status.key);
    lanes.push({
      key: status.key,
      label: status.label,
      rows: sortByIssueSpan(laneIssues, timeZone).map(flatRow),
    });
  }
  const unknown = [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right));
  for (const [key, laneIssues] of unknown) {
    lanes.push({
      key,
      label: key,
      rows: sortByIssueSpan(laneIssues, timeZone).map(flatRow),
    });
  }
  return lanes;
}

function assigneeLanes(issues: IssueRecord[], timeZone: string): RoadmapLane[] {
  const grouped = new Map<string, { label: string; issues: IssueRecord[] }>();
  for (const issue of issues) {
    const key = issue.assignee?.id ?? UNASSIGNED_KEY;
    const lane = grouped.get(key);
    if (lane === undefined) {
      grouped.set(key, {
        label: issue.assignee?.displayName ?? 'Unassigned',
        issues: [issue],
      });
      continue;
    }
    lane.issues.push(issue);
  }
  return [...grouped.entries()]
    .map(([key, lane]) => ({
      key,
      label: lane.label,
      rows: sortByIssueSpan(lane.issues, timeZone).map(flatRow),
    }))
    .sort((left, right) => {
      if (left.key === UNASSIGNED_KEY) {
        return 1;
      }
      if (right.key === UNASSIGNED_KEY) {
        return -1;
      }
      return left.label.localeCompare(right.label);
    });
}

export function buildLanes(
  issues: IssueRecord[],
  groupBy: RoadmapGroupBy,
  statuses: BoardStatus[],
  universe: IssueRecord[],
  timeZone: string,
): RoadmapLane[] {
  if (groupBy === 'tree') {
    return [{ key: TREE_LANE_KEY, label: 'Hierarchy', rows: buildTreeRows(universe, timeZone) }];
  }
  if (groupBy === 'status') {
    return statusLanes(issues, statuses, timeZone);
  }
  if (groupBy === 'assignee') {
    return assigneeLanes(issues, timeZone);
  }
  return [
    {
      key: 'all',
      label: 'All issues',
      rows: sortByIssueSpan(issues, timeZone).map(flatRow),
    },
  ];
}

export function buildRowLayout(
  lanes: RoadmapLane[],
  groupBy: RoadmapGroupBy,
  collapsed: ReadonlySet<string>,
): RoadmapLayout {
  const showHeader = groupBy === 'status' || groupBy === 'assignee';
  const laneLayouts: RoadmapLaneLayout[] = [];
  const rows: RoadmapRowLayout[] = [];
  let cursor = 0;
  for (const lane of lanes) {
    const headerTop = showHeader ? cursor : null;
    if (showHeader) {
      cursor += ROADMAP_LANE_HEADER_HEIGHT;
    }
    const laneRows: RoadmapRowLayout[] = [];
    for (const row of filterCollapsedRows(lane.rows, collapsed)) {
      const layoutRow: RoadmapRowLayout = { ...row, top: cursor };
      cursor += ROADMAP_ROW_HEIGHT;
      laneRows.push(layoutRow);
      rows.push(layoutRow);
    }
    laneLayouts.push({ key: lane.key, label: lane.label, headerTop, rows: laneRows });
  }
  return { lanes: laneLayouts, rows, height: cursor };
}
