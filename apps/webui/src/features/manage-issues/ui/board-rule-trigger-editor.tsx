import {
  type BoardRule,
  type BoardRuleInput,
  type BoardStatus,
  RUN_SETTLED_OUTCOMES,
} from '@harnesys/contracts';
import { useEffect, useState } from 'react';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { sortedStatuses } from '../model/board-columns';
import {
  parseVerdictTokens,
  type RunSettledTrigger,
  SCRIPT_SETTLED_OUTCOMES,
  type ScriptSettledTrigger,
  WORKFLOW_SETTLED_OUTCOMES,
  type WorkflowSettledTrigger,
} from '../model/rule-scripts';
import {
  DEFAULT_RUN_SETTLED_OUTCOMES,
  runSettledOutcomeLabel,
} from '../model/run-settled-outcomes';
import { OutcomesField } from './board-rule-outcomes-field';
import { ScriptStepInput } from './board-rule-script-step-input';

const EVENT_ITEMS = [
  { value: 'status_entered', label: 'Entering a status' },
  { value: 'issue_created', label: 'Issue created' },
  { value: 'run_settled', label: 'A run settles' },
  { value: 'script_settled', label: 'A script step settles' },
  { value: 'workflow_settled', label: 'A workflow step settles' },
];

const VERDICT_MODE_ITEMS = [
  { value: 'any', label: 'Any verdict' },
  { value: 'verdicts', label: 'Specific verdicts' },
  { value: 'noVerdict', label: 'No verdict branch' },
];

type VerdictMode = 'any' | 'verdicts' | 'noVerdict';
type SettledTrigger = RunSettledTrigger | ScriptSettledTrigger | WorkflowSettledTrigger;

function withoutStatusKey(trigger: SettledTrigger): SettledTrigger {
  if (trigger.type === 'run_settled') {
    return {
      type: 'run_settled',
      outcomes: trigger.outcomes,
      ...(trigger.verdicts !== undefined ? { verdicts: trigger.verdicts } : {}),
      ...(trigger.noVerdict === true ? { noVerdict: true } : {}),
    };
  }
  if (trigger.type === 'workflow_settled') {
    return {
      type: 'workflow_settled',
      step: trigger.step,
      outcomes: trigger.outcomes,
      ...(trigger.verdicts !== undefined ? { verdicts: trigger.verdicts } : {}),
      ...(trigger.noVerdict === true ? { noVerdict: true } : {}),
    };
  }
  return {
    type: 'script_settled',
    step: trigger.step,
    outcomes: trigger.outcomes,
    ...(trigger.verdicts !== undefined ? { verdicts: trigger.verdicts } : {}),
    ...(trigger.noVerdict === true ? { noVerdict: true } : {}),
  };
}

function verdictModeOf(trigger: SettledTrigger): VerdictMode {
  if (trigger.noVerdict === true) {
    return 'noVerdict';
  }
  return trigger.verdicts !== undefined && trigger.verdicts !== null ? 'verdicts' : 'any';
}

function withVerdictMode(trigger: SettledTrigger, mode: VerdictMode): SettledTrigger {
  if (trigger.type === 'run_settled') {
    const base: RunSettledTrigger = {
      type: 'run_settled',
      outcomes: trigger.outcomes,
      ...(trigger.statusKey !== undefined ? { statusKey: trigger.statusKey } : {}),
    };
    if (mode === 'noVerdict') {
      return { ...base, noVerdict: true };
    }
    if (mode === 'verdicts') {
      return { ...base, verdicts: trigger.verdicts ?? ['approved'] };
    }
    return base;
  }
  if (trigger.type === 'workflow_settled') {
    const base: WorkflowSettledTrigger = {
      type: 'workflow_settled',
      step: trigger.step,
      outcomes: trigger.outcomes,
      ...(trigger.statusKey !== undefined ? { statusKey: trigger.statusKey } : {}),
    };
    if (mode === 'noVerdict') {
      return { ...base, noVerdict: true };
    }
    if (mode === 'verdicts') {
      return { ...base, verdicts: trigger.verdicts ?? ['approved'] };
    }
    return base;
  }
  const base: ScriptSettledTrigger = {
    type: 'script_settled',
    step: trigger.step,
    outcomes: trigger.outcomes,
    ...(trigger.statusKey !== undefined ? { statusKey: trigger.statusKey } : {}),
  };
  if (mode === 'noVerdict') {
    return { ...base, noVerdict: true };
  }
  if (mode === 'verdicts') {
    return { ...base, verdicts: trigger.verdicts ?? ['approved'] };
  }
  return base;
}

function parseVerdicts(text: string): string[] | null {
  return parseVerdictTokens(text);
}

function VerdictsInput({
  verdicts,
  onChange,
}: {
  verdicts: string[];
  onChange: (verdicts: string[]) => void;
}) {
  const [text, setText] = useState(verdicts.join(', '));
  useEffect(() => {
    setText(verdicts.join(', '));
  }, [verdicts]);
  const parsed = parseVerdicts(text);
  return (
    <Input
      value={text}
      placeholder="approved, rejected"
      title="Lowercase tokens, comma separated (letters, digits, _ and -)"
      className={
        parsed === null
          ? 'h-7 flex-1 font-mono text-xs'
          : 'h-7 flex-1 border-destructive/50 font-mono text-xs'
      }
      aria-invalid={parsed === null}
      onChange={(event) => {
        setText(event.target.value);
        const next = parseVerdicts(event.target.value);
        if (next !== null) {
          onChange(next);
        }
      }}
      onBlur={() => {
        const next = parseVerdicts(text);
        if (next !== null) {
          onChange(next);
        }
      }}
    />
  );
}

export function TriggerEditor({
  rule,
  statuses,
  onPatch,
}: {
  rule: BoardRule;
  statuses: BoardStatus[];
  onPatch: (patch: Partial<BoardRuleInput>) => void;
}) {
  const statusItems = sortedStatuses(statuses);
  const statusItemsWithGlobal = [
    { value: '__any__', label: 'Any column (global edge)' },
    ...statusItems.map((status) => ({ value: status.key, label: status.label })),
  ];
  const trigger = rule.trigger;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Select
          items={EVENT_ITEMS}
          value={trigger.type}
          onValueChange={(value) => {
            if (value === 'issue_created') {
              onPatch({ trigger: { type: 'issue_created' } });
            } else if (value === 'run_settled') {
              onPatch({
                trigger: {
                  type: 'run_settled',
                  outcomes: [...DEFAULT_RUN_SETTLED_OUTCOMES],
                  ...(trigger.type === 'status_entered' ? { statusKey: trigger.statusKey } : {}),
                },
              });
            } else if (value === 'script_settled') {
              onPatch({
                trigger: {
                  type: 'script_settled',
                  step: 'check',
                  outcomes: [...SCRIPT_SETTLED_OUTCOMES],
                },
              });
            } else if (value === 'workflow_settled') {
              onPatch({
                trigger: {
                  type: 'workflow_settled',
                  step: 'check',
                  outcomes: [...WORKFLOW_SETTLED_OUTCOMES],
                },
              });
            } else if (statusItems[0]) {
              onPatch({
                trigger: { type: 'status_entered', statusKey: statusItems[0].key },
              });
            }
          }}
        >
          <SelectTrigger size="sm" className="w-40 shrink-0 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EVENT_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {trigger.type === 'status_entered' ? (
          <Select
            items={statusItems.map((item) => ({ value: item.key, label: item.label }))}
            value={trigger.statusKey}
            onValueChange={(value) =>
              value && onPatch({ trigger: { type: 'status_entered', statusKey: String(value) } })
            }
          >
            <SelectTrigger size="sm" className="min-w-0 flex-1 text-xs">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              {statusItems.map((item) => (
                <SelectItem key={item.key} value={item.key}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        {trigger.type === 'run_settled' ||
        trigger.type === 'script_settled' ||
        trigger.type === 'workflow_settled' ? (
          <Select
            items={statusItemsWithGlobal}
            value={trigger.statusKey ?? '__any__'}
            onValueChange={(value) => {
              const nextKey = value === '__any__' || !value ? undefined : String(value);
              onPatch({
                trigger:
                  nextKey === undefined
                    ? withoutStatusKey(trigger)
                    : { ...trigger, statusKey: nextKey },
              });
            }}
          >
            <SelectTrigger size="sm" className="min-w-0 flex-1 text-xs">
              <SelectValue placeholder="Source column" />
            </SelectTrigger>
            <SelectContent>
              {statusItemsWithGlobal.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>
      {trigger.type === 'run_settled' ? (
        <div className="flex flex-col gap-2">
          <OutcomesField
            ruleId={rule.id}
            outcomes={trigger.outcomes}
            options={RUN_SETTLED_OUTCOMES}
            labelFor={runSettledOutcomeLabel}
            onChange={(outcomes) => onPatch({ trigger: { ...trigger, outcomes } })}
          />
          <VerdictControls trigger={trigger} onPatch={onPatch} />
        </div>
      ) : null}
      {trigger.type === 'script_settled' ? (
        <div className="flex flex-col gap-2">
          <ScriptStepInput
            step={trigger.step}
            onCommit={(step) => onPatch({ trigger: { ...trigger, step } })}
          />
          <OutcomesField
            ruleId={rule.id}
            outcomes={trigger.outcomes}
            options={SCRIPT_SETTLED_OUTCOMES}
            labelFor={runSettledOutcomeLabel}
            onChange={(outcomes) => onPatch({ trigger: { ...trigger, outcomes } })}
          />
          <VerdictControls trigger={trigger} onPatch={onPatch} />
        </div>
      ) : null}
      {trigger.type === 'workflow_settled' ? (
        <div className="flex flex-col gap-2">
          <ScriptStepInput
            step={trigger.step}
            label="Workflow step"
            onCommit={(step) => onPatch({ trigger: { ...trigger, step } })}
          />
          <OutcomesField
            ruleId={rule.id}
            outcomes={trigger.outcomes}
            options={WORKFLOW_SETTLED_OUTCOMES}
            labelFor={runSettledOutcomeLabel}
            onChange={(outcomes) => onPatch({ trigger: { ...trigger, outcomes } })}
          />
          <VerdictControls trigger={trigger} onPatch={onPatch} />
        </div>
      ) : null}
    </div>
  );
}

function VerdictControls({
  trigger,
  onPatch,
}: {
  trigger: SettledTrigger;
  onPatch: (patch: Partial<BoardRuleInput>) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Select
        items={VERDICT_MODE_ITEMS}
        value={verdictModeOf(trigger)}
        onValueChange={(value) => {
          const mode = value as VerdictMode;
          onPatch({ trigger: withVerdictMode(trigger, mode) });
        }}
      >
        <SelectTrigger size="sm" className="w-40 shrink-0 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {VERDICT_MODE_ITEMS.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {trigger.verdicts !== undefined && trigger.verdicts !== null ? (
        <VerdictsInput
          verdicts={trigger.verdicts}
          onChange={(verdicts) => onPatch({ trigger: { ...trigger, verdicts } })}
        />
      ) : null}
    </div>
  );
}
