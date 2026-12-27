export type AskBudgetKind = 'steps' | 'tokens' | 'deadline';
export interface AskBudget {
  kind: AskBudgetKind;
  limit: number;
  used: number;
  defaultExtend: number;
}

export function budgetUnit(kind: AskBudgetKind): 'steps' | 'tokens' | 'min' {
  if (kind === 'tokens') {
    return 'tokens';
  }
  if (kind === 'deadline') {
    return 'min';
  }
  return 'steps';
}

export function defaultBudgetAmount(budget: AskBudget): number {
  if (budget.kind === 'deadline') {
    return Math.max(1, Math.round(budget.defaultExtend / 60000));
  }
  return Math.max(1, Math.floor(budget.defaultExtend));
}

export interface BudgetExtendPayload {
  approved: true;
  extend: number;
}

export function extendPayloadOf(budget: AskBudget, rawAmount: string): BudgetExtendPayload | null {
  const parsed = Number(rawAmount);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return null;
  }
  const extend = budget.kind === 'deadline' ? Math.floor(parsed * 60000) : Math.floor(parsed);
  return extend >= 1 ? { approved: true, extend } : null;
}
