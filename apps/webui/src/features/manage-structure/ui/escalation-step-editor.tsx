import type {
  ActorPublic,
  EscalationActionKind,
  EscalationEventKind,
  EscalationTargetKind,
} from '@harnesys/contracts';
import { ArrowDownIcon, ArrowUpIcon, Trash2Icon } from 'lucide-react';
import {
  ActorPicker,
  type ActorPickerEntry,
  type ActorPickerGroup,
  actorPickerGroups,
} from '@/entities/actor';
import type { Department } from '@/entities/department';
import {
  ESCALATION_ACTION_KIND_OPTIONS,
  ESCALATION_TARGET_KIND_OPTIONS,
  escalationActionAllowedForEvent,
  escalationActionAllowedForTarget,
  escalationActionKindLabel,
  escalationTargetAllowedForEvent,
  escalationTargetKindLabel,
} from '@/entities/escalation';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import {
  type EscalationStepDraft,
  isAssignableTargetKind,
  stepValidationProblems,
} from '../model/escalation-policy-draft';

function isTargetKind(value: string): value is EscalationTargetKind {
  return (ESCALATION_TARGET_KIND_OPTIONS as readonly string[]).includes(value);
}

function isActionKind(value: string): value is EscalationActionKind {
  return (ESCALATION_ACTION_KIND_OPTIONS as readonly string[]).includes(value);
}

function actorPickerGroupList(actors: readonly ActorPublic[]): ActorPickerGroup[] {
  return actorPickerGroups(actors.filter((actor) => actor.status === 'active'));
}

function unitPickerGroupList(departments: readonly Department[]): ActorPickerGroup[] {
  return actorPickerGroups(
    [],
    departments.map((department) => ({
      id: department.id,
      name: department.name,
      departmentKind: department.kind,
      leadName: department.lead?.displayName ?? null,
    })),
  );
}

export function EscalationStepEditor({
  index,
  event,
  step,
  departments,
  actors,
  canMoveUp,
  canMoveDown,
  canRemove,
  onChange,
  onRemove,
  onMove,
}: {
  index: number;
  event: EscalationEventKind;
  step: EscalationStepDraft;
  departments: readonly Department[];
  actors: readonly ActorPublic[];
  canMoveUp: boolean;
  canMoveDown: boolean;
  canRemove: boolean;
  onChange: (next: EscalationStepDraft) => void;
  onRemove: () => void;
  onMove: (direction: -1 | 1) => void;
}) {
  const problems = stepValidationProblems(step, event);
  const targetOptions = ESCALATION_TARGET_KIND_OPTIONS.filter((kind) =>
    escalationTargetAllowedForEvent(event, kind),
  );
  const actionOptions = ESCALATION_ACTION_KIND_OPTIONS.filter(
    (kind) =>
      escalationActionAllowedForEvent(event, kind) &&
      escalationActionAllowedForTarget(kind, step.targetKind),
  );
  const targetItems = Object.fromEntries(
    targetOptions.map((kind) => [kind, escalationTargetKindLabel(kind)]),
  );
  const actionItems = Object.fromEntries(
    actionOptions.map((kind) => [kind, escalationActionKindLabel(kind)]),
  );
  const unitItems = Object.fromEntries(
    departments.map((department) => [department.id, department.name]),
  );
  const activeActors = actors.filter((actor) => actor.status === 'active');
  const selectedActor = activeActors.find((actor) => actor.id === step.actorId) ?? null;
  const selectedUnit =
    departments.find((department) => department.id === step.departmentId) ?? null;
  const actorGroups = actorPickerGroupList(actors);
  const unitGroups = unitPickerGroupList(departments);
  const usesUnitPicker =
    step.targetKind === 'department-lead' || step.targetKind === 'department-members';
  const usesOptionalUnit = step.targetKind === 'lead-chain';

  const selectActor = (entry: ActorPickerEntry) => {
    if (entry.kind === 'actor') {
      onChange({ ...step, actorId: entry.actor.id });
    }
  };
  const selectUnit = (entry: ActorPickerEntry) => {
    if (entry.kind === 'unit') {
      onChange({ ...step, departmentId: entry.id });
    }
  };

  const changeTarget = (kind: EscalationTargetKind) => {
    const actionKind =
      step.actionKind === 'assign' && !isAssignableTargetKind(kind) ? 'notify' : step.actionKind;
    onChange({ ...step, targetKind: kind, actionKind });
  };

  return (
    <div
      className="flex flex-col gap-3 rounded-lg border border-border/60 px-3 py-3"
      data-testid={`escalation-step-${index}`}
    >
      <div className="flex items-center gap-2">
        <span className="font-mono text-[11px] text-muted-foreground">STEP {index + 1}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground text-xs">
          {escalationTargetKindLabel(step.targetKind)} ·{' '}
          {escalationActionKindLabel(step.actionKind)}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={!canMoveUp}
          aria-label="Move step up"
          onClick={() => onMove(-1)}
        >
          <ArrowUpIcon />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={!canMoveDown}
          aria-label="Move step down"
          onClick={() => onMove(1)}
        >
          <ArrowDownIcon />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-destructive hover:text-destructive"
          disabled={!canRemove}
          aria-label="Remove step"
          onClick={onRemove}
        >
          <Trash2Icon />
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <span className="font-medium text-xs">After (minutes)</span>
          <Input
            type="number"
            step="1"
            value={step.afterMinutes}
            aria-label="After minutes"
            aria-invalid={stepValidationProblems(step, event).some((problem) =>
              problem.includes('After minutes'),
            )}
            data-testid={`escalation-step-${index}-after`}
            onChange={(changeEvent) =>
              onChange({ ...step, afterMinutes: changeEvent.target.value })
            }
          />
          <span className="text-[10px] text-muted-foreground leading-snug">
            {event === 'issue.overdue'
              ? 'Negative values fire before the due date.'
              : 'Minutes after the event anchor.'}
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="font-medium text-xs">Action</span>
          <Select
            value={step.actionKind}
            items={actionItems}
            onValueChange={(value) => {
              if (typeof value === 'string' && isActionKind(value)) {
                onChange({ ...step, actionKind: value });
              }
            }}
          >
            <SelectTrigger className="w-full" size="sm" aria-label="Action">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {actionOptions.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {escalationActionKindLabel(kind)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {step.actionKind === 'set_status' ? (
            <Input
              value={step.statusKey}
              placeholder="blocked"
              aria-label="Status key"
              className="mt-1"
              data-testid={`escalation-step-${index}-status`}
              onChange={(changeEvent) => onChange({ ...step, statusKey: changeEvent.target.value })}
            />
          ) : null}
        </div>
        <div className="flex flex-col gap-1">
          <span className="font-medium text-xs">Target</span>
          <Select
            value={step.targetKind}
            items={targetItems}
            onValueChange={(value) => {
              if (typeof value === 'string' && isTargetKind(value)) {
                changeTarget(value);
              }
            }}
          >
            <SelectTrigger className="w-full" size="sm" aria-label="Target">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {targetOptions.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {escalationTargetKindLabel(kind)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {usesUnitPicker ? (
          <div className="flex flex-col gap-1">
            <span className="font-medium text-xs">Unit</span>
            <ActorPicker
              groups={unitGroups}
              placeholder={selectedUnit ? `${selectedUnit.name} · Unit` : 'Select a unit'}
              searchPlaceholder="Search units"
              emptyText="No matching units"
              testId={`escalation-step-${index}-unit-picker`}
              onSelect={selectUnit}
            />
          </div>
        ) : null}
        {usesOptionalUnit ? (
          <div className="flex flex-col gap-1">
            <span className="font-medium text-xs">Start unit</span>
            <Select
              value={step.departmentId}
              items={{ '': "Subject's owning unit", ...unitItems }}
              onValueChange={(value) => onChange({ ...step, departmentId: String(value ?? '') })}
            >
              <SelectTrigger className="w-full" size="sm" aria-label="Start unit">
                <SelectValue placeholder="Subject's owning unit" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">Subject&apos;s owning unit</SelectItem>
                {departments.map((department) => (
                  <SelectItem key={department.id} value={department.id}>
                    {department.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {step.targetKind === 'org-role' ? (
          <div className="flex flex-col gap-1">
            <span className="font-medium text-xs">Role</span>
            <Select
              value={step.role}
              items={{ owner: 'Owner', admin: 'Admin' }}
              onValueChange={(value) =>
                onChange({ ...step, role: value === 'admin' ? 'admin' : 'owner' })
              }
            >
              <SelectTrigger className="w-full" size="sm" aria-label="Role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="owner">Owner</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {step.targetKind === 'actor' ? (
          <div className="flex flex-col gap-1">
            <span className="font-medium text-xs">Actor</span>
            <ActorPicker
              groups={actorGroups}
              value={selectedActor}
              placeholder={
                activeActors.length === 0 ? 'No active actors available' : 'Select an active actor'
              }
              searchPlaceholder="Search people and agents"
              emptyText="No matching actors"
              disabled={activeActors.length === 0}
              testId={`escalation-step-${index}-actor-picker`}
              onSelect={selectActor}
            />
          </div>
        ) : null}
      </div>
      {problems.length > 0 ? (
        <ul className="flex list-disc flex-col gap-0.5 pl-4 text-destructive text-xs">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
