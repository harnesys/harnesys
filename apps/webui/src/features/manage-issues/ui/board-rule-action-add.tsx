import type { BoardStatus, RuleAction, RuleTriggerType } from '@harnesys/contracts';
import type { IssueLabelRecord } from '@harnesys/studio-shared';
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import type { Agent } from '@/entities/agent';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/shared/ui/popover';
import { sortedStatuses } from '../model/board-columns';

const ACTION_TYPE_ITEMS = [
  { value: 'assign', label: 'Assign to' },
  { value: 'wake_agent', label: 'Wake agent' },
  { value: 'redispatch', label: 'Redispatch' },
  { value: 'set_status', label: 'Move to' },
  { value: 'add_label', label: 'Add label' },
  { value: 'remove_label', label: 'Remove label' },
  { value: 'unassign', label: 'Clear assignee' },
  { value: 'notify', label: 'Notify' },
  { value: 'run_script', label: 'Run script' },
  { value: 'run_workflow', label: 'Run workflow' },
  { value: 'stop', label: 'Stop here' },
];

export function ActionAdd({
  ruleId,
  agents,
  statuses,
  labels,
  triggerType,
  onAdd,
}: {
  ruleId: string;
  agents: Agent[];
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
  triggerType: RuleTriggerType;
  onAdd: (action: RuleAction) => void;
}) {
  const [open, setOpen] = useState(false);
  const assignableAgents = agents.filter((agent) => !agent.parentId);
  const statusItems = sortedStatuses(statuses);
  const actionItems = ACTION_TYPE_ITEMS.filter(
    (item) => triggerType === 'run_settled' || item.value !== 'redispatch',
  );
  const disabled = new Set<string>();
  if (assignableAgents.length === 0) {
    disabled.add('wake_agent');
  }
  if (statusItems.length === 0) {
    disabled.add('set_status');
  }
  if (labels.length === 0) {
    disabled.add('add_label');
    disabled.add('remove_label');
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-testid={`board-rule-action-add-${ruleId}`}
        className="flex h-7 w-fit shrink-0 cursor-pointer items-center gap-1.5 rounded-[min(var(--radius-md),10px)] border border-border border-dashed bg-transparent px-2 font-medium text-muted-foreground text-xs outline-none transition-colors hover:bg-muted/50 hover:text-foreground data-[popup-open]:bg-muted"
      >
        <PlusIcon className="size-3.5" />
        Add action
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={4} className="w-48 p-1.5">
        <PopoverTitle className="px-1.5 pt-0.5 pb-1 text-muted-foreground text-xs">
          Add action
        </PopoverTitle>
        <div className="flex flex-col gap-0.5">
          {actionItems.map((item) => (
            <button
              key={item.value}
              type="button"
              disabled={disabled.has(item.value)}
              onClick={() => {
                const next = switchActionType(item.value, assignableAgents, statusItems, labels);
                if (next) {
                  onAdd(next);
                  setOpen(false);
                }
              }}
              className="flex h-7 w-full items-center gap-1.5 rounded-md px-1.5 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-40"
            >
              {item.label}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function switchActionType(
  type: string,
  agents: Agent[],
  statuses: BoardStatus[],
  labels: IssueLabelRecord[],
): RuleAction | null {
  if (type === 'assign') {
    return { type, target: { kind: 'assignee-department-lead' } };
  }
  if (type === 'wake_agent') {
    const agent = agents[0];
    return agent ? { type, agentId: agent.id } : null;
  }
  if (type === 'redispatch') {
    return { type };
  }
  if (type === 'set_status') {
    const status = statuses[0];
    return status ? { type, statusKey: status.key } : null;
  }
  if (type === 'add_label' || type === 'remove_label') {
    const label = labels[0];
    return label ? { type, labelId: label.id } : null;
  }
  if (type === 'notify') {
    return { type, targets: [{ targetKind: 'assignee' }], text: 'Rule fired' };
  }
  if (type === 'unassign') {
    return { type };
  }
  if (type === 'run_script') {
    return {
      type: 'run_script',
      step: 'check',
      script: {
        command: 'echo \'{"verdict":"pass"}\'',
        shell: 'bash',
        timeoutS: 30,
      },
      verdicts: [],
      phase: 'gate',
      comment: 'always',
    };
  }
  if (type === 'run_workflow') {
    return {
      type: 'run_workflow',
      step: 'workflow',
      workflowId: '00000000-0000-4000-8000-000000000000',
      verdicts: [],
      phase: 'gate',
      comment: 'always',
    };
  }
  if (type === 'stop') {
    return { type };
  }
  return null;
}
