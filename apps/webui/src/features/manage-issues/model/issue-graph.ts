import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { isClosedCategory, statusOf } from './board-columns';

export type IssueGraphEdgeType = 'blocks' | 'relates' | 'duplicate';

export interface IssueGraphNode {
  issue: IssueRecord;
  blockedBy: string[];
  blocks: string[];
  isBlocked: boolean;
}

export interface IssueGraphEdge {
  id: string;
  source: string;
  target: string;
  type: IssueGraphEdgeType;
}

export interface IssueGraphCounts {
  cards: number;
  blocked: number;
  links: number;
}

export interface IssueGraph {
  nodes: IssueGraphNode[];
  edges: IssueGraphEdge[];
  counts: IssueGraphCounts;
}

export interface IssueGraphInput {
  boardId: string;
  statuses: BoardStatus[];
  issues: IssueRecord[];
  includeArchived?: boolean;
}

function issueIsClosed(issue: IssueRecord, statuses: BoardStatus[]): boolean {
  if (issue.closedAt !== null || issue.archivedAt !== null) {
    return true;
  }
  const status = statusOf(statuses, issue.statusKey);
  return status !== undefined && isClosedCategory(status);
}

function undirectedPair(left: string, right: string): { source: string; target: string } {
  return left.localeCompare(right) <= 0
    ? { source: left, target: right }
    : { source: right, target: left };
}

function pushUnique(map: Map<string, string[]>, key: string, value: string): void {
  const values = map.get(key);
  if (values === undefined) {
    map.set(key, [value]);
    return;
  }
  if (!values.includes(value)) {
    values.push(value);
  }
}

export function buildIssueGraph({
  boardId,
  statuses,
  issues,
  includeArchived = false,
}: IssueGraphInput): IssueGraph {
  const cards = issues.filter(
    (issue) => issue.boardId === boardId && (includeArchived || issue.archivedAt === null),
  );
  const cardIds = new Set(cards.map((issue) => issue.id));
  const blockedBy = new Map<string, string[]>();
  const blocks = new Map<string, string[]>();
  const linked = new Set<string>();
  const edges: IssueGraphEdge[] = [];
  const edgeIds = new Set<string>();
  const addEdge = (edge: IssueGraphEdge) => {
    if (edgeIds.has(edge.id)) {
      return;
    }
    edgeIds.add(edge.id);
    edges.push(edge);
  };
  for (const card of cards) {
    for (const dependency of card.dependencies ?? []) {
      const otherId = dependency.dependsOnIssueId;
      if (!cardIds.has(otherId)) {
        continue;
      }
      linked.add(card.id);
      linked.add(otherId);
      if (dependency.type !== 'blocks') {
        const pair = undirectedPair(card.id, otherId);
        addEdge({
          id: `${dependency.type}:${pair.source}->${pair.target}`,
          source: pair.source,
          target: pair.target,
          type: dependency.type,
        });
        continue;
      }
      addEdge({
        id: `blocks:${otherId}->${card.id}`,
        source: otherId,
        target: card.id,
        type: 'blocks',
      });
      pushUnique(blockedBy, card.id, otherId);
      pushUnique(blocks, otherId, card.id);
    }
  }
  const visible = cards.filter((card) => linked.has(card.id) || !issueIsClosed(card, statuses));
  const open = new Map(visible.map((card) => [card.id, !issueIsClosed(card, statuses)] as const));
  const nodes: IssueGraphNode[] = visible.map((issue) => {
    const blockers = blockedBy.get(issue.id) ?? [];
    return {
      issue,
      blockedBy: blockers,
      blocks: blocks.get(issue.id) ?? [],
      isBlocked: blockers.some((blockerId) => open.get(blockerId) === true),
    };
  });
  const visibleEdges = edges.filter((edge) => open.has(edge.source) && open.has(edge.target));
  return {
    nodes,
    edges: visibleEdges,
    counts: {
      cards: nodes.length,
      blocked: nodes.filter((node) => node.isBlocked).length,
      links: visibleEdges.length,
    },
  };
}
