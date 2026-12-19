import type {
  BoardRule,
  BoardStatus,
  RuleAction,
  RuleCondition,
  RuleTrigger,
  RunSettledOutcome,
  ScriptSettledOutcome,
  StatusCategory,
} from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../ports/issue-tracker.ts';

const NOW = '2026-01-01T00:00:00.000Z';

export const A1 = '11111111-1111-4111-8111-111111111111';
export const A2 = '22222222-2222-4222-8222-222222222222';
export const A3 = '33333333-3333-4333-8333-333333333333';
export const T1 = '44444444-4444-4444-8444-444444444444';
export const T2 = '55555555-5555-4555-8555-555555555555';
export const T3 = '66666666-6666-4666-8666-666666666666';
export const T4 = '77777777-7777-4777-8777-777777777777';
export const T5 = '88888888-8888-4888-8888-888888888888';

export const ALL_OUTCOMES: RunSettledOutcome[] = [
  'completed',
  'failed',
  'budget-exhausted',
  'cancelled',
];

export const CODER = { kind: 'actor' as const, actorId: 'actor-coder' };

interface RuleParts {
  id: string;
  trigger: RuleTrigger;
  actions: RuleAction[];
  position: number;
  enabled?: boolean;
  conditions?: RuleCondition[];
}

function ruleOf(parts: RuleParts): BoardRule {
  return {
    id: parts.id,
    trigger: parts.trigger,
    actions: parts.actions,
    conditions: parts.conditions ?? [],
    guards: [],
    position: parts.position,
    enabled: parts.enabled ?? true,
  };
}

export function executorRule(
  id: string,
  statusKey: string,
  position: number,
  conditions: RuleCondition[] = [],
): BoardRule {
  return ruleOf({
    id,
    position,
    conditions,
    trigger: { type: 'status_entered', statusKey },
    actions: [{ type: 'assign', target: CODER }],
  });
}

export function scriptSettledRule(parts: {
  id: string;
  position: number;
  step: string;
  outcomes: ScriptSettledOutcome[];
  statusKey?: string;
  verdicts?: string[];
  noVerdict?: boolean;
  actions: RuleAction[];
  enabled?: boolean;
}): BoardRule {
  return ruleOf({
    id: parts.id,
    position: parts.position,
    enabled: parts.enabled,
    trigger: {
      type: 'script_settled',
      step: parts.step,
      outcomes: parts.outcomes,
      ...(parts.statusKey === undefined ? {} : { statusKey: parts.statusKey }),
      ...(parts.verdicts === undefined ? {} : { verdicts: parts.verdicts }),
      ...(parts.noVerdict === undefined ? {} : { noVerdict: parts.noVerdict }),
    },
    actions: parts.actions,
  });
}

export function settleRule(parts: {
  id: string;
  position: number;
  statusKey?: string;
  outcomes: RunSettledOutcome[];
  verdicts?: string[];
  noVerdict?: boolean;
  actions: RuleAction[];
  conditions?: RuleCondition[];
  enabled?: boolean;
}): BoardRule {
  return ruleOf({
    id: parts.id,
    position: parts.position,
    conditions: parts.conditions,
    enabled: parts.enabled,
    trigger: {
      type: 'run_settled',
      outcomes: parts.outcomes,
      ...(parts.statusKey === undefined ? {} : { statusKey: parts.statusKey }),
      ...(parts.verdicts === undefined ? {} : { verdicts: parts.verdicts }),
      ...(parts.noVerdict === undefined ? {} : { noVerdict: parts.noVerdict }),
    },
    actions: parts.actions,
  });
}

function statusOf(
  key: string,
  category: StatusCategory,
  order: number,
  isEntry = false,
): BoardStatus {
  return { key, label: key.toUpperCase(), category, order, isEntry };
}

export function boardOf(statuses: BoardStatus[], rules: BoardRule[]): IssueBoardRecord {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    departmentId: null,
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses,
    rules,
  };
}

export const TODO = statusOf('todo', 'backlog', 0, true);
export const DOING = statusOf('doing', 'started', 1);
export const REVIEW = statusOf('review', 'started', 2);
export const DONE = statusOf('done', 'finished', 3);
export const TRIAGE = statusOf('triage', 'started', 4);
