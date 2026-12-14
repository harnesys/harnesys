import type {
  BoardRule,
  BoardRuleInput,
  GuardCheck,
  GuardCheckType,
  GuardOnFail,
  RuleGuard,
} from '@harnesys/contracts';
import type { IssueLabelRecord } from '@harnesys/studio-shared';
import { PlusIcon, TrashIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';

const GUARD_CHECK_ITEMS: Array<{ value: GuardCheckType; label: string }> = [
  { value: 'no_open_blockers', label: 'No open blockers' },
  { value: 'has_source', label: 'Has source' },
  { value: 'has_branch', label: 'Has branch' },
  { value: 'has_label', label: 'Has label' },
  { value: 'has_not_label', label: "Doesn't have label" },
];

const GUARD_ON_FAIL_ITEMS = [
  { value: 'block', label: 'Block' },
  { value: 'needs_owner', label: 'Needs owner' },
  { value: 'skip', label: 'Skip rule' },
];

function guardCheckItems(labels: IssueLabelRecord[]) {
  return labels.length > 0
    ? GUARD_CHECK_ITEMS
    : GUARD_CHECK_ITEMS.filter(
        (item) => item.value !== 'has_label' && item.value !== 'has_not_label',
      );
}

function nextCheck(type: GuardCheckType, labels: IssueLabelRecord[]): GuardCheck {
  if (type === 'has_label') {
    return { type: 'has_label', labelId: labels[0]?.id ?? '' };
  }
  if (type === 'has_not_label') {
    return { type: 'has_not_label', labelId: labels[0]?.id ?? '' };
  }
  if (type === 'has_source') {
    return { type: 'has_source' };
  }
  if (type === 'has_branch') {
    return { type: 'has_branch' };
  }
  return { type: 'no_open_blockers' };
}

function GuardRow({
  guard,
  labels,
  onChange,
  onRemove,
}: {
  guard: RuleGuard;
  labels: IssueLabelRecord[];
  onChange: (guard: RuleGuard) => void;
  onRemove: () => void;
}) {
  const checkItems = guardCheckItems(labels);
  const labelId =
    guard.check.type === 'has_label' || guard.check.type === 'has_not_label'
      ? guard.check.labelId
      : null;
  return (
    <div className="flex flex-col gap-1.5 rounded-md border bg-muted/20 px-2 py-1.5">
      <div className="flex items-center gap-1.5">
        <Select
          items={checkItems}
          value={guard.check.type}
          onValueChange={(value) =>
            onChange({ ...guard, check: nextCheck(value as GuardCheckType, labels) })
          }
        >
          <SelectTrigger size="sm" className="min-w-0 flex-1 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {checkItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          items={GUARD_ON_FAIL_ITEMS}
          value={guard.onFail}
          onValueChange={(value) => onChange({ ...guard, onFail: value as GuardOnFail })}
        >
          <SelectTrigger size="sm" className="w-28 shrink-0 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {GUARD_ON_FAIL_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Remove guard"
          title="Remove guard"
          className="text-muted-foreground hover:text-destructive"
          onClick={onRemove}
        >
          <TrashIcon className="size-3.5" />
        </Button>
      </div>
      {labelId === null ? null : (
        <Select
          items={labels.map((item) => ({ value: item.id, label: item.title }))}
          value={labelId}
          onValueChange={(value) => {
            if (!value) {
              return;
            }
            const labelKey = guard.check.type === 'has_label' ? 'has_label' : 'has_not_label';
            onChange({ ...guard, check: { type: labelKey, labelId: String(value) } });
          }}
        >
          <SelectTrigger size="sm" className="w-full text-xs">
            <SelectValue placeholder="Label" />
          </SelectTrigger>
          <SelectContent>
            {labels.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Input
        value={guard.reason ?? ''}
        placeholder="Reason shown when the guard blocks (optional)"
        className="h-7 text-xs"
        onChange={(event) => {
          const reason = event.target.value;
          const next: RuleGuard = { check: guard.check, onFail: guard.onFail };
          onChange(reason.trim() === '' ? next : { ...next, reason });
        }}
      />
    </div>
  );
}

export function GuardsEditor({
  rule,
  labels,
  onPatch,
}: {
  rule: BoardRule;
  labels: IssueLabelRecord[];
  onPatch: (patch: Partial<BoardRuleInput>) => void;
}) {
  const guards = rule.guards;
  const addGuard = (): void => {
    onPatch({
      guards: [...guards, { check: { type: 'no_open_blockers' }, onFail: 'block' }],
    });
  };
  return (
    <div className="flex flex-col gap-1.5">
      {guards.length === 0 ? (
        <p className="text-muted-foreground text-xs italic">
          No guards — the rule always fires when its trigger and conditions match.
        </p>
      ) : (
        guards.map((guard, index) => (
          <GuardRow
            key={`${guard.check.type}-${index}`}
            guard={guard}
            labels={labels}
            onChange={(next) =>
              onPatch({ guards: guards.map((item, i) => (i === index ? next : item)) })
            }
            onRemove={() => onPatch({ guards: guards.filter((_, i) => i !== index) })}
          />
        ))
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-1 h-7 w-fit shrink-0 gap-1.5 border-dashed px-2 font-medium text-muted-foreground text-xs hover:text-foreground"
        onClick={addGuard}
      >
        <PlusIcon className="size-3.5" />
        Add guard
      </Button>
    </div>
  );
}
