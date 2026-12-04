import type { ActorPublic, DepartmentMemberRole } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { MessageCircleIcon, Trash2Icon } from 'lucide-react';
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
    <div className="flex flex-col gap-3" data-testid="structure-unit-members">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-medium text-sm">Members</p>
        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
          {department.members.length}
        </span>
      </div>
      {department.members.length === 0 ? (
        <p className="rounded-md border border-dashed px-3 py-5 text-center text-muted-foreground text-xs">
          No members yet. Add people and agents to make this unit real.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border/30 rounded-lg border">
          {department.members.map((member) => (
            <li
              key={member.actor.id}
              className="flex flex-wrap items-center gap-2 px-2.5 py-2"
              data-testid={`structure-member-${member.actor.id}`}
            >
              <ActorAvatar actor={member.actor} size="md" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm">{member.actor.displayName}</span>
                  <ActorKindBadge kind={member.actor.kind} />
                  {member.isPrimary ? <RowChip tone="accent">Primary</RowChip> : null}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {departmentMemberRoleLabel(member.role)}
                  {member.actor.status !== 'active' ? ' · ' : ''}
                  {member.actor.status !== 'active' ? (
                    <ActorStatusBadge status={member.actor.status} />
                  ) : null}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="text-muted-foreground hover:text-foreground"
                  title={
                    actorMessageDisabledReason(member.actor) ??
                    `Message ${member.actor.displayName}`
                  }
                  aria-label={`Message ${member.actor.displayName}`}
                  disabled={
                    actorMessageDisabledReason(member.actor) !== null || busy === member.actor.id
                  }
                  data-testid={`structure-member-message-${member.actor.id}`}
                  onClick={() => messageActor(member.actor)}
                >
                  <MessageCircleIcon />
                </Button>
                {canManage ? (
                  <span className="flex shrink-0 items-center gap-1.5">
                    <Select
                      value={member.role}
                      items={Object.fromEntries(
                        ROLE_OPTIONS.map((role) => [role, departmentMemberRoleLabel(role)]),
                      )}
                      disabled={busy === member.actor.id}
                      onValueChange={(next) => {
                        if (next === 'lead' || next === 'deputy' || next === 'member') {
                          void changeRole(member.actor.id, next);
                        }
                      }}
                    >
                      <SelectTrigger size="sm" className="w-24">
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
                    <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Switch
                        size="sm"
                        checked={member.isPrimary}
                        disabled={busy === member.actor.id}
                        aria-label={`Primary unit for ${member.actor.displayName}`}
                        onCheckedChange={(checked) => void togglePrimary(member.actor.id, checked)}
                      />
                      Primary
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="text-muted-foreground hover:text-destructive"
                      title="Remove member"
                      aria-label={`Remove ${member.actor.displayName}`}
                      disabled={busy === member.actor.id}
                      onClick={() => void remove(member.actor.id, member.actor.displayName)}
                    >
                      <Trash2Icon />
                    </Button>
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {error ? <SettingsErrorBanner message={error} testId="structure-members-error" /> : null}
      {canManage ? (
        <div className="flex flex-col gap-2 rounded-lg border border-dashed px-2.5 py-2.5">
          <p className="font-medium text-xs">Add a person or agent</p>
          <ActorPicker
            groups={addGroups}
            value={selectedActor}
            placeholder="Choose a person or agent"
            testId="structure-member-picker"
            onSelect={onPickActor}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={addRole}
              items={Object.fromEntries(
                ROLE_OPTIONS.map((role) => [role, departmentMemberRoleLabel(role)]),
              )}
              disabled={busy === 'add'}
              onValueChange={(next) => {
                if (next === 'lead' || next === 'deputy' || next === 'member') {
                  setAddRole(next);
                }
              }}
            >
              <SelectTrigger size="sm" className="w-28">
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
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Switch
                size="sm"
                checked={addPrimary}
                disabled={busy === 'add'}
                aria-label="Make the new membership primary"
                onCheckedChange={setAddPrimary}
              />
              Primary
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
    </div>
  );
}
