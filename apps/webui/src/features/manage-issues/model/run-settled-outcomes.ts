import { RUN_SETTLED_OUTCOMES, type RunSettledOutcome } from '@harnesys/contracts';

const OUTCOME_LABEL_OVERRIDES: Partial<Record<RunSettledOutcome, string>> = {
  'budget-exhausted': 'Budget exhausted',
};

export function runSettledOutcomeLabel(outcome: string): string {
  const override = OUTCOME_LABEL_OVERRIDES[outcome as RunSettledOutcome];
  if (override !== undefined) {
    return override;
  }
  return outcome
    .split('-')
    .filter((part) => part !== '')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export const DEFAULT_RUN_SETTLED_OUTCOMES: RunSettledOutcome[] = RUN_SETTLED_OUTCOMES.filter(
  (outcome) => outcome !== 'cancelled',
);
