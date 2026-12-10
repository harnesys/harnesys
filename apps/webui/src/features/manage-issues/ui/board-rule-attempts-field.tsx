import type { AttemptsCondition, RuleAttemptsOp, RuleAttemptsScope } from '@harnesys/contracts';
import type { FocusEvent } from 'react';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';

const SCOPE_ITEMS: { value: RuleAttemptsScope; label: string }[] = [
  { value: 'status', label: 'Runs in status' },
  { value: 'assignee', label: 'Runs for assignee' },
  { value: 'rule', label: 'Runs by this rule' },
];

const OP_ITEMS: { value: RuleAttemptsOp; label: string }[] = [
  { value: 'gte', label: 'At least' },
  { value: 'eq', label: 'Exactly' },
  { value: 'lt', label: 'Fewer than' },
];

const FIELD_CLASS =
  'h-7 min-w-0 flex-1 rounded-[min(var(--radius-md),10px)] text-xs data-[size=sm]:rounded-[min(var(--radius-md),10px)]';

export function defaultAttemptsCondition(): AttemptsCondition {
  return { type: 'attempts', scope: 'status', op: 'gte', value: 1 };
}

export function AttemptsField({
  condition,
  onChange,
}: {
  condition: AttemptsCondition;
  onChange: (condition: AttemptsCondition) => void;
}) {
  const commitValue = (event: FocusEvent<HTMLInputElement>): void => {
    const raw = event.target.value.trim();
    const value = Number(raw);
    if (raw !== '' && Number.isInteger(value) && value >= 0) {
      if (value !== condition.value) {
        onChange({ ...condition, value });
      }
      return;
    }
    event.target.value = String(condition.value);
  };

  return (
    <>
      <Select
        items={SCOPE_ITEMS}
        value={condition.scope}
        onValueChange={(value) =>
          value && onChange({ ...condition, scope: String(value) as RuleAttemptsScope })
        }
      >
        <SelectTrigger size="sm" className={FIELD_CLASS}>
          <SelectValue placeholder="Scope" />
        </SelectTrigger>
        <SelectContent>
          {SCOPE_ITEMS.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        items={OP_ITEMS}
        value={condition.op}
        onValueChange={(value) =>
          value && onChange({ ...condition, op: String(value) as RuleAttemptsOp })
        }
      >
        <SelectTrigger size="sm" className="h-7 w-28 shrink-0 text-xs">
          <SelectValue placeholder="Operator" />
        </SelectTrigger>
        <SelectContent>
          {OP_ITEMS.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        key={condition.value}
        type="number"
        min={0}
        step={1}
        defaultValue={String(condition.value)}
        aria-label="Runs"
        className="h-7 w-16 shrink-0 text-xs"
        onBlur={commitValue}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.currentTarget.blur();
          }
        }}
        data-testid="rule-condition-attempts-value"
      />
    </>
  );
}
