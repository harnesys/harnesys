import { RUN_SETTLED_OUTCOMES, type RunSettledOutcome } from '@harnesys/contracts';
import { Checkbox } from '@/shared/ui/checkbox';
import { RUN_SETTLED_OUTCOME_LABELS } from '../model/run-settled-outcomes';

export function OutcomesField({
  ruleId,
  outcomes,
  onChange,
}: {
  ruleId: string;
  outcomes: RunSettledOutcome[];
  onChange: (outcomes: RunSettledOutcome[]) => void;
}) {
  const selected = new Set(outcomes);
  const toggle = (outcome: RunSettledOutcome, checked: boolean): void => {
    const next = checked ? [...outcomes, outcome] : outcomes.filter((item) => item !== outcome);
    if (next.length === 0) {
      return;
    }
    onChange(RUN_SETTLED_OUTCOMES.filter((item) => next.includes(item)));
  };

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {RUN_SETTLED_OUTCOMES.map((outcome) => {
        const checked = selected.has(outcome);
        const locked = checked && outcomes.length === 1;
        const id = `rule-outcome-${ruleId}-${outcome}`;
        return (
          <span key={outcome} className="flex items-center gap-1.5">
            <Checkbox
              id={id}
              checked={checked}
              disabled={locked}
              title={locked ? 'Keep at least one outcome' : undefined}
              onCheckedChange={(next) => toggle(outcome, next === true)}
              data-testid={`rule-outcome-${outcome}`}
            />
            <label
              htmlFor={id}
              className="cursor-pointer text-muted-foreground text-xs hover:text-foreground"
            >
              {RUN_SETTLED_OUTCOME_LABELS[outcome]}
            </label>
          </span>
        );
      })}
    </div>
  );
}
