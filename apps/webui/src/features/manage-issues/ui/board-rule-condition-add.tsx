import type { RuleCondition, RuleConditionType } from '@harnesys/contracts';
import type { IssueLabelRecord } from '@harnesys/studio-shared';
import { ChevronLeftIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/shared/ui/popover';
import { defaultAttemptsCondition } from './board-rule-attempts-field';
import { LabelPicker } from './label-editor/label-picker';

export const CONDITION_TYPE_ITEMS = [
  { value: 'has_label', label: 'Label is' },
  { value: 'has_not_label', label: "Label isn't" },
  { value: 'has_priority', label: 'Priority is' },
  { value: 'has_type', label: 'Type is' },
  { value: 'has_open_blockers', label: 'Open blockers' },
  { value: 'assignee_kind', label: 'Assignee kind' },
  { value: 'attempts', label: 'Attempts' },
];

const LABEL_CONDITION_TYPES: RuleConditionType[] = ['has_label', 'has_not_label'];

export function isLabelCondition(
  condition: RuleCondition,
): condition is Extract<RuleCondition, { labelId: string }> {
  return condition.type === 'has_label' || condition.type === 'has_not_label';
}

export function ConditionAdd({
  orgId,
  ruleId,
  onAdd,
}: {
  orgId: string;
  ruleId: string;
  onAdd: (condition: RuleCondition) => void;
}) {
  const [open, setOpen] = useState(false);
  const [labelMode, setLabelMode] = useState<'has_label' | 'has_not_label' | null>(null);

  const close = (): void => {
    setOpen(false);
    setLabelMode(null);
  };

  const add = (condition: RuleCondition): void => {
    onAdd(condition);
    close();
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setLabelMode(null);
        }
      }}
    >
      <PopoverTrigger
        data-testid={`board-rule-condition-add-${ruleId}`}
        className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[min(var(--radius-md),10px)] border border-border border-dashed bg-transparent px-2 font-medium text-muted-foreground text-xs outline-none transition-colors hover:bg-muted/50 hover:text-foreground data-[popup-open]:bg-muted"
      >
        <PlusIcon className="size-3.5" />
        Add condition
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={4} className="w-56 p-1.5">
        {labelMode ? (
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => setLabelMode(null)}
              className="flex items-center gap-1 rounded-md px-1 py-1 text-left text-muted-foreground text-xs transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <ChevronLeftIcon className="size-3.5" />
              {labelMode === 'has_label' ? 'Label is' : "Label isn't"}
            </button>
            <LabelPicker
              orgId={orgId}
              selected={[]}
              single
              manage
              onChange={(selected) => {
                const labelId = selected[0];
                if (labelId) {
                  add({ type: labelMode, labelId });
                }
              }}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            <PopoverTitle className="px-1.5 pt-0.5 pb-1 text-muted-foreground text-xs">
              Add condition
            </PopoverTitle>
            {CONDITION_TYPE_ITEMS.map((item) => (
              <ConditionOption
                key={item.value}
                label={item.label}
                onClick={() => {
                  if (item.value === 'has_label' || item.value === 'has_not_label') {
                    setLabelMode(item.value);
                    return;
                  }
                  add(defaultCondition(String(item.value)));
                }}
              />
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function ConditionOption({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-7 w-full items-center gap-1.5 rounded-md px-1.5 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground"
    >
      {label}
    </button>
  );
}

function defaultCondition(type: string): RuleCondition {
  if (type === 'has_priority') {
    return { type: 'has_priority', priority: 3 };
  }
  if (type === 'has_type') {
    return { type: 'has_type', issueType: 'task' };
  }
  if (type === 'assignee_kind') {
    return { type: 'assignee_kind', value: 'agent' };
  }
  if (type === 'attempts') {
    return defaultAttemptsCondition();
  }
  return { type: 'has_open_blockers', value: true };
}

export function switchConditionType(
  type: string,
  prev: RuleCondition,
  labels: IssueLabelRecord[],
): RuleCondition | null {
  if (LABEL_CONDITION_TYPES.includes(type as RuleConditionType)) {
    const labelId = isLabelCondition(prev) ? prev.labelId : labels[0]?.id;
    return labelId ? { type: type as 'has_label' | 'has_not_label', labelId } : null;
  }
  if (type === 'has_priority') {
    return { type, priority: prev.type === 'has_priority' ? prev.priority : 3 };
  }
  if (type === 'has_type') {
    return { type, issueType: prev.type === 'has_type' ? prev.issueType : 'task' };
  }
  if (type === 'has_open_blockers') {
    return { type, value: prev.type === 'has_open_blockers' ? prev.value : true };
  }
  if (type === 'assignee_kind') {
    return { type, value: prev.type === 'assignee_kind' ? prev.value : 'agent' };
  }
  if (type === 'attempts') {
    return prev.type === 'attempts' ? prev : defaultAttemptsCondition();
  }
  return null;
}
