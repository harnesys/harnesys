import type { AssigneeKind, IssueType, RuleCondition } from '@harnesys/contracts';
import type { IssueLabelRecord } from '@harnesys/studio-shared';
import { TrashIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import {
  ISSUE_PRIORITY_META,
  ISSUE_PRIORITY_OPTIONS,
  ISSUE_TYPE_LABELS,
  ISSUE_TYPE_OPTIONS,
  issueTypeIcon,
} from '../model/issue-meta';
import { AttemptsField } from './board-rule-attempts-field';
import {
  CONDITION_TYPE_ITEMS,
  isLabelCondition,
  switchConditionType,
} from './board-rule-condition-add';
import { LabelPickerPopover, RuleLabelTriggerLabel } from './label-editor/label-picker';

const FIELD_CLASS =
  'h-7 min-w-0 flex-1 rounded-[min(var(--radius-md),10px)] text-xs data-[size=sm]:rounded-[min(var(--radius-md),10px)]';

export function ConditionRow({
  orgId,
  condition,
  labels,
  onChange,
  onRemove,
}: {
  orgId: string;
  condition: RuleCondition;
  labels: IssueLabelRecord[];
  onChange: (condition: RuleCondition) => void;
  onRemove: () => void;
}) {
  const label = isLabelCondition(condition)
    ? labels.find((item) => item.id === condition.labelId)
    : undefined;

  return (
    <div className="flex items-center gap-2" data-testid={`rule-condition-${condition.type}`}>
      <Select
        items={CONDITION_TYPE_ITEMS}
        value={condition.type}
        onValueChange={(value) => {
          const next = switchConditionType(String(value), condition, labels);
          if (next) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger size="sm" className="w-32 shrink-0 rounded-[min(var(--radius-md),10px)]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {CONDITION_TYPE_ITEMS.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {isLabelCondition(condition) ? (
        <LabelPickerPopover
          orgId={orgId}
          selected={[condition.labelId]}
          onChange={(selected) => {
            const labelId = selected[0];
            if (labelId) {
              onChange({ type: condition.type, labelId });
            }
          }}
          single
          manage
          align="start"
          trigger={{
            className:
              'flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-[min(var(--radius-md),10px)] border border-input bg-transparent px-2 text-left text-xs text-foreground transition-colors hover:bg-muted/40',
            testId: `rule-condition-label-${condition.labelId}`,
            children: <RuleLabelTriggerLabel label={label} />,
          }}
        />
      ) : null}
      {condition.type === 'has_priority' ? (
        <Select
          items={ISSUE_PRIORITY_OPTIONS.map((value) => ({
            value: String(value),
            label: ISSUE_PRIORITY_META[value].label,
          }))}
          value={String(condition.priority)}
          onValueChange={(value) =>
            value && onChange({ type: 'has_priority', priority: Number(value) })
          }
        >
          <SelectTrigger size="sm" className={FIELD_CLASS}>
            <SelectValue placeholder="Priority" />
          </SelectTrigger>
          <SelectContent>
            {ISSUE_PRIORITY_OPTIONS.map((value) => (
              <SelectItem key={value} value={String(value)}>
                <span className="flex items-center gap-1.5">
                  {ISSUE_PRIORITY_META[value].icon}
                  {ISSUE_PRIORITY_META[value].label}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      {condition.type === 'has_type' ? (
        <Select
          items={ISSUE_TYPE_OPTIONS.map((value) => ({
            value,
            label: ISSUE_TYPE_LABELS[value],
          }))}
          value={condition.issueType}
          onValueChange={(value) =>
            value && onChange({ type: 'has_type', issueType: String(value) as IssueType })
          }
        >
          <SelectTrigger size="sm" className={FIELD_CLASS}>
            <SelectValue placeholder="Type" />
          </SelectTrigger>
          <SelectContent>
            {ISSUE_TYPE_OPTIONS.map((value) => (
              <SelectItem key={value} value={value}>
                <span className="flex items-center gap-1.5">
                  {issueTypeIcon(value)}
                  {ISSUE_TYPE_LABELS[value]}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      {condition.type === 'has_open_blockers' ? (
        <Select
          items={[
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'No' },
          ]}
          value={condition.value ? 'yes' : 'no'}
          onValueChange={(value) =>
            value && onChange({ type: 'has_open_blockers', value: value === 'yes' })
          }
        >
          <SelectTrigger size="sm" className={FIELD_CLASS}>
            <SelectValue placeholder="Blockers" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="yes">Yes</SelectItem>
            <SelectItem value="no">No</SelectItem>
          </SelectContent>
        </Select>
      ) : null}
      {condition.type === 'assignee_kind' ? (
        <Select
          items={[
            { value: 'user', label: 'Person' },
            { value: 'agent', label: 'Agent' },
            { value: 'none', label: 'Unassigned' },
          ]}
          value={condition.value}
          onValueChange={(value) =>
            value && onChange({ type: 'assignee_kind', value: value as AssigneeKind })
          }
        >
          <SelectTrigger size="sm" className={FIELD_CLASS}>
            <SelectValue placeholder="Assignee kind" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="user">Person</SelectItem>
            <SelectItem value="agent">Agent</SelectItem>
            <SelectItem value="none">Unassigned</SelectItem>
          </SelectContent>
        </Select>
      ) : null}
      {condition.type === 'attempts' ? (
        <AttemptsField condition={condition} onChange={onChange} />
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Remove condition"
        className="shrink-0 text-muted-foreground hover:text-destructive"
        onClick={onRemove}
      >
        <TrashIcon className="size-3.5" />
      </Button>
    </div>
  );
}
