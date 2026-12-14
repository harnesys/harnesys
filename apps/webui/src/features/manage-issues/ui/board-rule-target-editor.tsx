import type { ActorPublic, AssignmentTarget, RuleNotificationTarget } from '@harnesys/contracts';
import { Building2Icon, PlusIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import {
  ActorAvatar,
  ActorPicker,
  type ActorPickerEntry,
  actorPickerGroups,
} from '@/entities/actor';
import type { Department } from '@/entities/department';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { assignTargetLabel, notificationTargetLabel } from '../model/rule-targets';

const FIELD_CLASS =
  'h-7 min-w-0 flex-1 rounded-[min(var(--radius-md),10px)] text-xs data-[size=sm]:rounded-[min(var(--radius-md),10px)]';

export function pickerGroups(actors: readonly ActorPublic[], departments: readonly Department[]) {
  return actorPickerGroups(
    actors,
    departments.map((department) => ({
      id: department.id,
      name: department.name,
      departmentKind: department.kind,
      leadName: department.lead?.displayName ?? null,
    })),
  );
}

export function AssignTargetEditor({
  target,
  actors,
  departments,
  onChange,
}: {
  target: AssignmentTarget;
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  onChange: (target: AssignmentTarget) => void;
}) {
  const groups = pickerGroups(actors, departments);
  const selectedActor =
    target.kind === 'actor' ? (actors.find((actor) => actor.id === target.actorId) ?? null) : null;
  const value = selectedActor;
  const assignLead = (): void => {
    if (target.kind === 'assignee-department-lead') {
      return;
    }
    onChange({ kind: 'assignee-department-lead' });
  };
  return (
    <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
      <ActorPicker
        groups={groups}
        value={value}
        placeholder={
          target.kind === 'actor'
            ? 'Select an actor'
            : assignTargetLabel(target, actors, departments)
        }
        searchPlaceholder="Search people, agents and units"
        testId="rule-assign-target-picker"
        triggerClassName="h-7 min-h-0 py-0 text-xs"
        onSelect={(entry) => onChange(targetForEntry(entry))}
      />
      {target.kind !== 'assignee-department-lead' ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="h-5 w-fit px-1 text-[10px] text-muted-foreground"
          onClick={assignLead}
        >
          Use assignee&apos;s unit lead
        </Button>
      ) : null}
    </div>
  );
}

export function NotifyTargetsEditor({
  targets,
  actors,
  departments,
  onChange,
}: {
  targets: RuleNotificationTarget[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  onChange: (targets: RuleNotificationTarget[]) => void;
}) {
  const groups = pickerGroups(actors, departments);
  const [kind, setKind] = useState('extra');
  const add = (target: RuleNotificationTarget): void => {
    onChange([...targets, target]);
  };
  const remove = (index: number): void => {
    onChange(targets.filter((_, itemIndex) => itemIndex !== index));
  };
  const replace = (index: number, target: RuleNotificationTarget): void => {
    onChange(targets.map((item, itemIndex) => (itemIndex === index ? target : item)));
  };
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      {targets.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {targets.map((target, index) => (
            <span
              key={`${target.targetKind}-${index}`}
              className="flex min-w-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px]"
            >
              <TargetMark target={target} actors={actors} departments={departments} />
              <span className="max-w-32 truncate">
                {notificationTargetLabel(target, actors, departments)}
              </span>
              <button
                type="button"
                aria-label="Remove notification target"
                onClick={() => remove(index)}
              >
                <XIcon className="size-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="flex items-center gap-1">
        <ActorPicker
          groups={groups}
          placeholder="Add person, agent or unit"
          searchPlaceholder="Search people, agents and units"
          testId="rule-notify-target-picker"
          triggerClassName="h-7 min-h-0 py-0 text-xs"
          onSelect={(entry) => add(notificationTargetForEntry(entry))}
        />
        <Select
          items={EXTRA_TARGET_ITEMS}
          value={kind}
          onValueChange={(next) => {
            if (typeof next !== 'string') {
              return;
            }
            setKind(next);
            const target = extraTarget(next, departments);
            if (target) {
              add(target);
            }
            setKind('extra');
          }}
        >
          <SelectTrigger size="sm" className={FIELD_CLASS} aria-label="Add notification target">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EXTRA_TARGET_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {targets.map((target, index) =>
        target.targetKind === 'department-members' ? (
          <Select
            key={`unit-members-${index}`}
            items={departments.map((department) => ({
              value: department.id,
              label: department.name,
            }))}
            value={target.departmentId}
            onValueChange={(next) =>
              typeof next === 'string' &&
              replace(index, { targetKind: 'department-members', departmentId: next })
            }
          >
            <SelectTrigger size="sm" className={FIELD_CLASS}>
              <SelectValue placeholder="Unit" />
            </SelectTrigger>
            <SelectContent>
              {departments.map((department) => (
                <SelectItem key={department.id} value={department.id}>
                  {department.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null,
      )}
    </div>
  );
}

const EXTRA_TARGET_ITEMS: readonly { value: string; label: string }[] = [
  { value: 'extra', label: 'More targets' },
  { value: 'assignee', label: 'Assignee' },
  { value: 'assignee-department-lead', label: "Assignee's unit lead" },
  { value: 'org-role-owner', label: 'Org owner' },
  { value: 'org-role-admin', label: 'Org admin' },
  { value: 'author', label: 'Issue author' },
  { value: 'unit-members', label: 'Unit members' },
];

function extraTarget(
  kind: string,
  departments: readonly Department[],
): RuleNotificationTarget | null {
  if (kind === 'assignee') {
    return { targetKind: 'assignee' };
  }
  if (kind === 'assignee-department-lead') {
    return { targetKind: 'assignee-department-lead' };
  }
  if (kind === 'author') {
    return { targetKind: 'author' };
  }
  if (kind === 'org-role-owner') {
    return { targetKind: 'org-role', role: 'owner' };
  }
  if (kind === 'org-role-admin') {
    return { targetKind: 'org-role', role: 'admin' };
  }
  const department = departments[0];
  return kind === 'unit-members' && department
    ? { targetKind: 'department-members', departmentId: department.id }
    : null;
}

function targetForEntry(entry: ActorPickerEntry): AssignmentTarget {
  return entry.kind === 'unit'
    ? { kind: 'department-lead', departmentId: entry.id }
    : { kind: 'actor', actorId: entry.actor.id };
}

function notificationTargetForEntry(entry: ActorPickerEntry): RuleNotificationTarget {
  return entry.kind === 'unit'
    ? { targetKind: 'department-lead', departmentId: entry.id }
    : { targetKind: 'actor', actorId: entry.actor.id };
}

function TargetMark({
  target,
  actors,
  departments,
}: {
  target: RuleNotificationTarget;
  actors: readonly ActorPublic[];
  departments: readonly Department[];
}) {
  if (target.targetKind === 'actor') {
    const actor = actors.find((item) => item.id === target.actorId);
    return actor ? <ActorAvatar actor={actor} size="xs" /> : <PlusIcon className="size-3" />;
  }
  const department =
    'departmentId' in target
      ? departments.find((item) => item.id === target.departmentId)
      : undefined;
  return (
    <Building2Icon
      className="size-3 shrink-0 text-muted-foreground"
      aria-label={department?.name}
    />
  );
}
