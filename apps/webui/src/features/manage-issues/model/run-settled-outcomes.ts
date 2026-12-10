import type { RunSettledOutcome } from '@harnesys/contracts';

export const RUN_SETTLED_OUTCOME_LABELS: Record<RunSettledOutcome, string> = {
  completed: 'Completed',
  failed: 'Failed',
  'budget-exhausted': 'Budget exhausted',
  cancelled: 'Cancelled',
};

export const DEFAULT_RUN_SETTLED_OUTCOMES: RunSettledOutcome[] = [
  'completed',
  'failed',
  'budget-exhausted',
];
