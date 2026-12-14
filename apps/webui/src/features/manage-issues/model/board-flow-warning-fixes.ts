import type {
  BoardFlow,
  BoardFlowWarning,
  BoardRule,
  BoardRuleInput,
  BoardStatus,
} from '@harnesys/contracts';
import { type SettleOutcome, settleDraft } from './board-settle-draft';

const FIX_LABELS: Record<string, string> = {
  'missing-executor': 'Add executor rule',
  'missing-outcome': 'Cover outcomes',
  'dead-end': 'Add settle edge',
};

export function warningFixLabel(warning: BoardFlowWarning): string | null {
  return FIX_LABELS[warning.kind] ?? null;
}

export function warningFixDraft(input: {
  warning: BoardFlowWarning;
  flow: BoardFlow;
  rules: BoardRule[];
  statuses: BoardStatus[];
}): BoardRuleInput | null {
  const { warning, flow, rules, statuses } = input;
  if (warning.kind === 'missing-executor') {
    const node = flow.nodes.find((entry) => entry.statusKey === warning.statusKey);
    if (node === undefined) {
      return null;
    }
    return {
      trigger: { type: 'status_entered', statusKey: node.statusKey },
      conditions: [],
      actions: [{ type: 'assign', target: { kind: 'assignee-department-lead' } }],
      guards: [],
      position: rules.length,
      enabled: true,
    };
  }
  if (warning.kind !== 'missing-outcome' && warning.kind !== 'dead-end') {
    return null;
  }
  const node = flow.nodes.find((entry) => entry.statusKey === warning.statusKey);
  if (node === undefined) {
    return null;
  }
  const outcomes: SettleOutcome[] =
    warning.kind === 'missing-outcome'
      ? warning.missingOutcomes
      : node.outcomes.map((entry) => entry.outcome);
  if (outcomes.length === 0) {
    return null;
  }
  const draft = settleDraft({
    node,
    outcomes,
    rules,
    statuses,
  });
  if (draft.target === null) {
    return null;
  }
  return {
    trigger: draft.trigger,
    conditions: [],
    actions: [{ type: 'set_status', statusKey: draft.target }],
    guards: [],
    position: rules.length,
    enabled: true,
  };
}
