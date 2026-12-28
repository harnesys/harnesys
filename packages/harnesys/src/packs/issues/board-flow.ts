import type {
  BoardFlow,
  BoardFlowEdge,
  BoardFlowMode,
  BoardFlowNode,
  BoardFlowNodeGate,
  BoardRule,
  BoardStatus,
} from '@harnesys/contracts';
import { declaresSettledTransitions } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../ports/issue-tracker.ts';
import {
  assignTargetOf,
  edgesOf,
  type FlowEdgeSource,
  outcomeCoverage,
} from './board-flow-edges.ts';
import { scriptWarnings } from './board-flow-script-warnings.ts';
import { scriptsOf } from './board-flow-scripts.ts';
import { boardFlowWarnings } from './board-flow-warnings.ts';
import { workflowWarnings } from './board-flow-workflow-warnings.ts';
import { workflowsOf } from './board-flow-workflows.ts';

function nodeGatesOf(status: BoardStatus, rules: BoardRule[]): BoardFlowNodeGate[] {
  return rules.flatMap((rule) => {
    if (
      !rule.enabled ||
      rule.trigger.type !== 'status_entered' ||
      rule.trigger.statusKey !== status.key
    ) {
      return [];
    }
    return rule.actions.flatMap((action): BoardFlowNodeGate[] => {
      if (
        (action.type !== 'run_script' && action.type !== 'run_workflow') ||
        (action.phase ?? 'gate') !== 'gate'
      ) {
        return [];
      }
      return [
        {
          kind: action.type === 'run_script' ? 'script' : 'workflow',
          step: action.step,
          ruleId: rule.id,
        },
      ];
    });
  });
}

function nodeOf(status: BoardStatus, rules: BoardRule[], edges: BoardFlowEdge[]): BoardFlowNode {
  const executor = rules.find(
    (rule) =>
      rule.enabled &&
      rule.trigger.type === 'status_entered' &&
      rule.trigger.statusKey === status.key &&
      assignTargetOf(rule.actions) !== null,
  );
  return {
    statusKey: status.key,
    label: status.label,
    category: status.category,
    entry: status.isEntry,
    maxRunsPerStatus: status.maxRunsPerStatus ?? null,
    maxConcurrentRuns: status.maxConcurrentRuns ?? null,
    assignTarget: executor === undefined ? null : assignTargetOf(executor.actions),
    gates: nodeGatesOf(status, rules),
    outcomes: outcomeCoverage(status.key, status.category === 'started' ? edges : []),
  };
}

export function projectBoardFlow(board: IssueBoardRecord): BoardFlow {
  const rules = [...board.rules].sort((left, right) => left.position - right.position);
  const sources = rules.flatMap((rule): FlowEdgeSource[] =>
    rule.trigger.type === 'run_settled' ? [{ rule, trigger: rule.trigger }] : [],
  );
  const edges = sources.flatMap(edgesOf);
  const scripts = scriptsOf(rules);
  const workflows = workflowsOf(rules);
  const statuses = [...board.statuses].sort((left, right) => left.order - right.order);
  const nodes = statuses.map((status) => nodeOf(status, rules, edges));
  const mode: BoardFlowMode = declaresSettledTransitions(board.rules) ? 'flow' : 'manual';
  const warnings =
    mode === 'flow'
      ? boardFlowWarnings({
          sources,
          edges,
          nodes,
          rules,
          statusKeys: new Set(statuses.map((status) => status.key)),
          statusOrder: new Map(statuses.map((status, index) => [status.key, index])),
        })
      : [...scriptWarnings(rules), ...workflowWarnings(rules)];
  return {
    boardId: board.id,
    maxConcurrentRuns: board.maxConcurrentRuns ?? null,
    mode,
    nodes,
    edges,
    scripts,
    workflows,
    warnings,
  };
}
