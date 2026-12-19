import { Checkbox } from '@/shared/ui/checkbox';

export function OutcomesField<T extends string>({
  ruleId,
  outcomes,
  options,
  labelFor,
  onChange,
}: {
  ruleId: string;
  outcomes: T[];
  options: readonly T[];
  labelFor: (outcome: T) => string;
  onChange: (outcomes: T[]) => void;
}) {
  const selected = new Set(outcomes);
  const toggle = (outcome: T, checked: boolean): void => {
    const next = checked ? [...outcomes, outcome] : outcomes.filter((item) => item !== outcome);
    if (next.length === 0) {
      return;
    }
    onChange(options.filter((item) => next.includes(item)));
  };

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {options.map((outcome) => {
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
              {labelFor(outcome)}
            </label>
          </span>
        );
      })}
    </div>
  );
}
