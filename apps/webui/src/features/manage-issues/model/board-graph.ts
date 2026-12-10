import type {
  BoardRuleRecord,
  BoardStatus,
  IssueBoardRecord,
  IssueRecord,
  StatusCategory,
} from '@harnesys/studio-shared';
import { ruleAssignActions, rulesForStatus, sortedStatuses } from './board-columns';

export type BoardGraphNodeKind = 'manual' | 'executable';

export interface BoardGraphNode {
  status: BoardStatus;
  kind: BoardGraphNodeKind;
  issueCount: number;
  issueIds: string[];
  dispatchRules: BoardRuleRecord[];
}

export type BoardGraphEventTriggerKind = 'issue_created' | 'run_settled';

export interface BoardGraphEventRule {
  rule: BoardRuleRecord;
  triggerKind: BoardGraphEventTriggerKind;
}

export interface BoardGraphEdge {
  rule: BoardRuleRecord;
  fromStatusKey: string;
  toStatusKey: string;
  isBackEdge: boolean;
}

export interface BoardGraph {
  nodes: BoardGraphNode[];
  edges: BoardGraphEdge[];
  eventRules: BoardGraphEventRule[];
}

function nodeKind(category: StatusCategory): BoardGraphNodeKind {
  return category === 'started' ? 'executable' : 'manual';
}

function isBackEdge(
  rank: Map<string, number>,
  fromStatusKey: string,
  toStatusKey: string,
): boolean {
  const from = rank.get(fromStatusKey);
  const to = rank.get(toStatusKey);
  if (from === undefined || to === undefined) {
    return false;
  }
  return to <= from;
}

export function buildBoardGraph(board: IssueBoardRecord, issues: IssueRecord[]): BoardGraph {
  const statuses = sortedStatuses(board.statuses);
  const rank = new Map(statuses.map((status, index) => [status.key, index] as const));
  const boardIssues = issues.filter((issue) => issue.boardId === board.id);
  const rules = [...board.rules]
    .filter((rule) => rule.enabled)
    .sort((a, b) => a.position - b.position);
  const nodes = statuses.map((status) => {
    const issueIds = boardIssues
      .filter((issue) => issue.statusKey === status.key)
      .map((issue) => issue.id);
    return {
      status,
      kind: nodeKind(status.category),
      issueCount: issueIds.length,
      issueIds,
      dispatchRules: rulesForStatus(rules, status.key).filter(
        (rule) => ruleAssignActions(rule).length > 0,
      ),
    };
  });
  const edges: BoardGraphEdge[] = [];
  const eventRules: BoardGraphEventRule[] = [];
  for (const rule of rules) {
    if (rule.trigger.type === 'status_entered') {
      for (const action of rule.actions) {
        if (action.type !== 'set_status') {
          continue;
        }
        edges.push({
          rule,
          fromStatusKey: rule.trigger.statusKey,
          toStatusKey: action.statusKey,
          isBackEdge: isBackEdge(rank, rule.trigger.statusKey, action.statusKey),
        });
      }
      continue;
    }
    eventRules.push({ rule, triggerKind: rule.trigger.type });
  }
  return { nodes, edges, eventRules };
}
