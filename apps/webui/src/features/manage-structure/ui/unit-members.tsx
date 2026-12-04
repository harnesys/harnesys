import type {
  ActorPublic,
  DepartmentMemberPublic,
  DepartmentMemberRole,
} from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { MessageCircleIcon, MoreHorizontalIcon, StarIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import {
  ActorAvatar,
  ActorKindBadge,
  ActorPicker,
  type ActorPickerEntry,
  ActorStatusBadge,
  actorMessageDisabledReason,
  actorPickerGroups,
} from '@/entities/actor';
import { type Department, departmentMemberRoleLabel } from '@/entities/department';
import {
  addDepartmentMember,
  removeDepartmentMember,
  updateDepartment,
  updateDepartmentMember,
} from '@/features/manage-department';
import { useMessageActor } from '@/features/message-actor';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { Switch } from '@/shared/ui/switch';
import { toast } from '@/shared/ui/toast';
import { departmentActionError } from '../model/structure-errors';

const ROLE_OPTIONS: readonly DepartmentMemberRole[] = ['lead', 'deputy', 'member'];

export function UnitMembers({
  orgId,
  department,
  actors,
  departments,
  canManage,
}: {
  orgId: string;
  department: Department;
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [selectedActorId, setSelectedActorId] = useState('');
  const [addRole, setAddRole] = useState<DepartmentMemberRole>('member');
  const [addPrimary, setAddPrimary] = useState(false);
  const messageActor = useMessageActor();
  const memberIds = new Set(department.members.map((member) => member.actor.id));
  const availableActors = actors.filter((actor) => !memberIds.has(actor.id));
  const selectedActor = actors.find((actor) => actor.id === selectedActorId) ?? null;
  const addGroups = actorPickerGroups(availableActors).map((group) => ({
    ...group,
    entries: group.entries.map((entry) =>
      entry.kind === 'actor' && entry.actor.status !== 'active'
        ? { ...entry, disabledReason: 'Only active actors can join a unit' }
        : entry,
    ),
  }));

  const handleError = (err: unknown, fallback: string) => {
    setError(departmentActionError(err, departments, fallback));
  };

  const changeRole = async (actorId: string, role: DepartmentMemberRole) => {
    setBusy(actorId);
    try {
      if (role === 'lead') {
        await updateDepartment(queryClient, orgId, department.id, { leadActorId: actorId });
      } else {
        await updateDepartmentMember(queryClient, orgId, department.id, actorId, { role });
      }
      setError(null);
    } catch (err) {
      handleError(err, 'Could not change the member role');
    } finally {
      setBusy(null);
    }
  };

  const togglePrimary = async (actorId: string, isPrimary: boolean) => {
    setBusy(actorId);
    try {
      await updateDepartmentMember(queryClient, orgId, department.id, actorId, { isPrimary });
      setError(null);
    } catch (err) {
      handleError(err, 'Could not change the primary unit');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (actorId: string, name: string) => {
    const confirmed = await alert.confirm({
      title: `Remove ${name} from ${department.name}?`,
      description: 'The actor keeps their other memberships and assignments.',
      confirmText: 'Remove',
      variant: 'destructive',
    });
    if (!confirmed) {
      return;
    }
    setBusy(actorId);
    try {
      await removeDepartmentMember(queryClient, orgId, department.id, actorId);
      toast.add({ title: 'Member removed', description: name });
      setError(null);
    } catch (err) {
      handleError(err, 'Could not remove the member');
    } finally {
      setBusy(null);
    }
  };

  const addSelected = async () => {
    if (!selectedActor) {
      return;
    }
    setBusy('add');
    try {
      await addDepartmentMember(queryClient, orgId, department.id, {
        actorId: selectedActor.id,
        role: addRole,
        isPrimary: addPrimary,
      });
      setSelectedActorId('');
      setAddRole('member');
      setAddPrimary(false);
      setError(null);
      toast.add({ title: 'Member added', description: selectedActor.displayName });
    } catch (err) {
      handleError(err, 'Could not add the member');
    } finally {
      setBusy(null);
    }
  };

  const onPickActor = (entry: ActorPickerEntry) => {
    if (entry.kind === 'actor') {
      setSelectedActorId(entry.actor.id);
    }
  };

  return (
    <div className="flex flex-col gap-4" data-testid="structure-unit-members">
      {canManage ? (
        <div className="flex flex-col gap-2.5 rounded-xl border bg-card px-3 py-3">
          <p className="font-medium text-sm">Add a person or agent</p>
          <ActorPicker
            groups={addGroups}
            value={selectedActor}
            placeholder="Choose a person or agent"
            testId="structure-member-picker"
            onSelect={onPickActor}
          />
          <div className="flex flex-wrap items-center gap-3">
            <RoleSelect
              value={addRole}
              disabled={busy === 'add'}
              className="w-28"
              onChange={setAddRole}
            />
            <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
              <Switch
                size="sm"
                checked={addPrimary}
                disabled={busy === 'add'}
                aria-label="Make the new membership primary"
                onCheckedChange={setAddPrimary}
              />
              Primary unit
            </span>
            <Button
              type="button"
              size="sm"
              className="ml-auto"
              disabled={!selectedActor || busy === 'add'}
              data-testid="structure-member-add"
              onClick={() => void addSelected()}
            >
              {busy === 'add' ? 'Adding...' : 'Add member'}
            </Button>
          </div>
        </div>
      ) : null}
      {error ? <SettingsErrorBanner message={error} testId="structure-members-error" /> : null}
      {department.members.length === 0 ? (
        <p className="rounded-xl border border-dashed px-3 py-8 text-center text-muted-foreground text-xs">
          No members yet. Add people and agents to make this unit real.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border/40 overflow-hidden rounded-xl border bg-card">
          {department.members.map((member) => (
            <MemberRow
              key={member.actor.id}
              member={member}
              canManage={canManage}
              busy={busy === member.actor.id}
              onRole={(role) => void changeRole(member.actor.id, role)}
              onPrimary={(value) => void togglePrimary(member.actor.id, value)}
              onRemove={() => void remove(member.actor.id, member.actor.displayName)}
              onMessage={() => messageActor(member.actor)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function RoleSelect({
  value,
  disabled,
  className,
  onChange,
}: {
  value: DepartmentMemberRole;
  disabled: boolean;
  className?: string;
  onChange: (role: DepartmentMemberRole) => void;
}) {
  return (
    <Select
      value={value}
      items={Object.fromEntries(
        ROLE_OPTIONS.map((role) => [role, departmentMemberRoleLabel(role)]),
      )}
      disabled={disabled}
      onValueChange={(next) => {
        if (next === 'lead' || next === 'deputy' || next === 'member') {
          onChange(next);
        }
      }}
    >
      <SelectTrigger size="sm" className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {ROLE_OPTIONS.map((role) => (
          <SelectItem key={role} value={role}>
            {departmentMemberRoleLabel(role)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function MemberRow({
  member,
  canManage,
  busy,
  onRole,
  onPrimary,
  onRemove,
  onMessage,
}: {
  member: DepartmentMemberPublic;
  canManage: boolean;
  busy: boolean;
  onRole: (role: DepartmentMemberRole) => void;
  onPrimary: (value: boolean) => void;
  onRemove: () => void;
  onMessage: () => void;
}) {
  const messageReason = actorMessageDisabledReason(member.actor);
  return (
    <li
      className="flex min-w-0 items-center gap-3 px-3 py-2.5"
      data-testid={`structure-member-${member.actor.id}`}
    >
      <ActorAvatar actor={member.actor} size="md" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="truncate font-medium text-sm">{member.actor.displayName}</span>
          <ActorKindBadge kind={member.actor.kind} />
          {member.isPrimary ? <RowChip tone="accent">Primary</RowChip> : null}
          {member.actor.status !== 'active' ? (
            <ActorStatusBadge status={member.actor.status} />
          ) : null}
        </span>
        {canManage ? null : (
          <span className="text-muted-foreground text-xs">
            {departmentMemberRoleLabel(member.role)}
          </span>
        )}
      </span>
      {canManage ? (
        <RoleSelect value={member.role} disabled={busy} className="w-24" onChange={onRole} />
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground"
              disabled={busy}
              aria-label={`Actions for ${member.actor.displayName}`}
            />
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem
            disabled={messageReason !== null}
            onClick={onMessage}
            data-testid={`structure-member-message-${member.actor.id}`}
          >
            <MessageCircleIcon />
            Message
          </DropdownMenuItem>
          {canManage ? (
            <>
              <DropdownMenuItem onClick={() => onPrimary(!member.isPrimary)}>
                <StarIcon />
                {member.isPrimary ? 'Unset primary unit' : 'Make primary unit'}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={onRemove}>
                <Trash2Icon />
                Remove from unit
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
