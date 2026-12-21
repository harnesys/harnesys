import type {
  ActorPublic,
  AssignAction,
  BoardStatus,
  ExecutionProfileListItem,
  RuleAction,
  RuleTriggerType,
} from '@harnesys/contracts';
import type { IssueLabelRecord } from '@harnesys/studio-shared';
import { TrashIcon } from 'lucide-react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { sortedStatuses } from '../model/board-columns';
import { switchActionType } from './board-rule-action-add';
import { AgentSelect } from './board-rule-agent-select';
import { RunScriptControls } from './board-rule-script-controls';
import { AssignTargetEditor, NotifyTargetsEditor } from './board-rule-target-editor';
import { RunWorkflowControls } from './board-rule-workflow-controls';
import { LabelPickerPopover, RuleLabelTriggerLabel } from './label-editor/label-picker';

const INHERIT_PROFILE = '__inherit__';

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

const TYPE_TRIGGER_CLASS = 'w-36 shrink-0 rounded-[min(var(--radius-md),10px)]';
const FIELD_CLASS =
  'h-7 min-w-0 flex-1 rounded-[min(var(--radius-md),10px)] text-xs data-[size=sm]:rounded-[min(var(--radius-md),10px)]';

export function ActionRow({
  action,
  orgId,
  statuses,
  agents,
  actors,
  departments,
  profiles,
  defaultProfileId,
  labels,
  triggerType,
  onPatch,
  onRemove,
}: {
  action: RuleAction;
  orgId: string;
  statuses: BoardStatus[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  profiles: ExecutionProfileListItem[];
  defaultProfileId: string;
  labels: IssueLabelRecord[];
  triggerType: RuleTriggerType;
  onPatch: (action: RuleAction) => void;
  onRemove: () => void;
}) {
  const statusItems = sortedStatuses(statuses);
  const assignableAgents = agents.filter((agent) => !agent.parentId);
  const showRedispatch = triggerType === 'run_settled' || action.type === 'redispatch';
  const actionItems = ACTION_TYPE_ITEMS.filter(
    (item) => item.value !== 'redispatch' || showRedispatch,
  );
  const agent =
    action.type === 'wake_agent'
      ? assignableAgents.find((item) => item.id === action.agentId)
      : undefined;
  const inheritedProfileId = agent?.executionProfileId ?? defaultProfileId;
  const label =
    action.type === 'add_label' || action.type === 'remove_label'
      ? labels.find((item) => item.id === action.labelId)
      : undefined;

  return (
    <div className="flex flex-col gap-1.5" data-testid={`rule-action-${action.type}`}>
      <div className="flex items-center gap-2">
        <Select
          items={actionItems}
          value={action.type}
          onValueChange={(value) => {
            const next = switchActionType(String(value), assignableAgents, statusItems, labels);
            if (next) {
              onPatch(next);
            }
          }}
        >
          <SelectTrigger size="sm" className={TYPE_TRIGGER_CLASS}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {actionItems.map((item) => (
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
          aria-label="Remove action"
          className="ml-auto shrink-0 text-muted-foreground hover:text-destructive"
          onClick={onRemove}
        >
          <TrashIcon className="size-3.5" />
        </Button>
      </div>
      <div className="flex min-w-0 flex-wrap items-start gap-2">
        {action.type === 'assign' ? (
          <AssignControls
            action={action}
            actors={actors}
            departments={departments}
            profiles={profiles}
            inheritedProfileId={inheritedProfileId}
            onPatch={onPatch}
          />
        ) : null}
        {action.type === 'wake_agent' ? (
          <AgentSelect
            agents={assignableAgents}
            value={action.agentId}
            onChange={(agentId) => agentId && onPatch({ type: 'wake_agent', agentId })}
          />
        ) : null}
        {action.type === 'redispatch' ? (
          <AgentSelect
            agents={assignableAgents}
            value={action.agentId ?? ''}
            emptyLabel="Current assignee"
            onChange={(agentId) =>
              onPatch(agentId ? { type: 'redispatch', agentId } : { type: 'redispatch' })
            }
          />
        ) : null}
        {action.type === 'set_status' ? (
          <Select
            items={statusItems.map((item) => ({ value: item.key, label: item.label }))}
            value={action.statusKey}
            onValueChange={(value) =>
              value && onPatch({ type: 'set_status', statusKey: String(value) })
            }
          >
            <SelectTrigger size="sm" className={FIELD_CLASS}>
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
        {action.type === 'add_label' || action.type === 'remove_label' ? (
          <LabelPickerPopover
            orgId={orgId}
            selected={[action.labelId]}
            onChange={(selected) => {
              const labelId = selected[0];
              if (labelId) {
                onPatch({ type: action.type, labelId });
              }
            }}
            single
            manage
            align="start"
            trigger={{
              className:
                'flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-[min(var(--radius-md),10px)] border border-input bg-transparent px-2 text-left text-xs text-foreground transition-colors hover:bg-muted/40',
              testId: `board-rule-action-label-${action.labelId}`,
              children: <RuleLabelTriggerLabel label={label} />,
            }}
          />
        ) : null}
        {action.type === 'notify' ? (
          <NotifyControls
            action={action}
            actors={actors}
            departments={departments}
            onPatch={onPatch}
          />
        ) : null}
        {action.type === 'stop' ? (
          <span className="min-w-0 flex-1 text-muted-foreground text-xs">
            Ignore every rule below this one
          </span>
        ) : null}
        {action.type === 'unassign' ? (
          <span className="min-w-0 flex-1 text-muted-foreground text-xs">
            Remove the current assignee
          </span>
        ) : null}
        {action.type === 'run_script' ? (
          <RunScriptControls action={action} onPatch={onPatch} />
        ) : null}
        {action.type === 'run_workflow' ? (
          <RunWorkflowControls action={action} orgId={orgId} onPatch={onPatch} />
        ) : null}
      </div>
    </div>
  );
}

function AssignControls({
  action,
  actors,
  departments,
  profiles,
  inheritedProfileId,
  onPatch,
}: {
  action: AssignAction;
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  profiles: ExecutionProfileListItem[];
  inheritedProfileId: string;
  onPatch: (action: RuleAction) => void;
}) {
  return (
    <>
      <AssignTargetEditor
        target={action.target}
        actors={actors}
        departments={departments}
        onChange={(target) => onPatch({ ...action, target })}
      />
      {profiles.length > 0 ? (
        <Select
          items={[
            { value: INHERIT_PROFILE, label: "Agent's default" },
            ...profiles.map((profile) => ({ value: profile.id, label: profile.name })),
          ]}
          value={action.executionProfileId ?? INHERIT_PROFILE}
          onValueChange={(value) =>
            onPatch({
              type: 'assign',
              target: action.target,
              executionProfileId: !value || value === INHERIT_PROFILE ? undefined : String(value),
            })
          }
        >
          <SelectTrigger
            size="sm"
            className={cn(
              FIELD_CLASS,
              'min-w-0 flex-1 basis-36 text-muted-foreground',
              action.executionProfileId && 'text-foreground',
            )}
          >
            <SelectValue placeholder="Agent's default" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={INHERIT_PROFILE}>Agent&apos;s default</SelectItem>
            {profiles.map((profile) => (
              <SelectItem key={profile.id} value={profile.id}>
                {profile.name}
                {profile.id === inheritedProfileId ? ' (inherited)' : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </>
  );
}

function NotifyControls({
  action,
  actors,
  departments,
  onPatch,
}: {
  action: Extract<RuleAction, { type: 'notify' }>;
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  onPatch: (action: RuleAction) => void;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <NotifyTargetsEditor
        targets={action.targets}
        actors={actors}
        departments={departments}
        onChange={(targets) =>
          onPatch({ ...action, targets: targets.length > 0 ? targets : action.targets })
        }
      />
      <Input
        value={action.text}
        onChange={(event) => onPatch({ ...action, text: event.target.value })}
        onBlur={(event) => {
          if (!event.target.value.trim()) {
            onPatch({ ...action, text: 'Rule fired' });
          }
        }}
        className="h-7 min-w-0 flex-1 text-xs"
        placeholder="Notification text"
      />
    </div>
  );
}
