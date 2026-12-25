import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { ActorPicker, type ActorPickerEntry, actorPickerGroups } from '@/entities/actor';
import type { Department } from '@/entities/department';
import { useDepartmentStore } from '@/entities/department';
import { orgActorsQuery } from '@/shared/api';
import { alert, type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';
import { deleteDepartment, updateDepartment } from '../model/department-mutations';

export type DepartmentSettingsResult = 'saved' | 'deleted' | null;

interface DepartmentSettingsDialogData {
  department: Department;
}

function DepartmentSettingsDialog({
  data,
  onResolve,
}: DialogComponentProps<DepartmentSettingsResult, DepartmentSettingsDialogData>) {
  const queryClient = useQueryClient();
  const department = data?.department;
  const actorsQuery = useQuery(orgActorsQuery(department?.orgId ?? ''));
  const hasChildren = useDepartmentStore((state) =>
    department ? state.items.some((item) => item.parentId === department.id) : false,
  );
  const [name, setName] = useState(department?.name ?? '');
  const [leadActorId, setLeadActorId] = useState(department?.lead?.id ?? '');
  const [busy, setBusy] = useState(false);

  if (!department) {
    onResolve?.(null);
    return null;
  }

  const actors = actorsQuery.data?.items ?? [];
  const selectedLead = leadActorId
    ? (actors.find((actor) => actor.id === leadActorId) ??
      (department.lead?.id === leadActorId ? department.lead : null))
    : null;
  const leadGroups = actorPickerGroups(actors).map((group) => ({
    ...group,
    entries: group.entries.map((entry) =>
      entry.kind === 'actor' && entry.actor.status !== 'active'
        ? { ...entry, disabledReason: 'Only active actors can lead a unit' }
        : entry,
    ),
  }));

  const save = async (): Promise<DepartmentSettingsResult> => {
    setBusy(true);
    try {
      const nextName = name.trim();
      const nextLead = leadActorId === '' ? null : leadActorId;
      const body: { name?: string; leadActorId?: string | null } = {};
      if (nextName !== department.name) {
        body.name = nextName;
      }
      if (nextLead !== (department.lead?.id ?? null)) {
        body.leadActorId = nextLead;
      }
      if (Object.keys(body).length > 0) {
        await updateDepartment(queryClient, department.orgId, department.id, body);
      }
      return 'saved';
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not save department',
      });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const remove = async (): Promise<DepartmentSettingsResult> => {
    const confirmed = await alert.confirm({
      title: `Delete ${department.name}?`,
      description: 'Agents in this department will be moved to Ungrouped.',
      confirmText: 'Delete',
      variant: 'destructive',
    });
    if (!confirmed) {
      return null;
    }
    try {
      await deleteDepartment(queryClient, department.orgId, department.id);
      return 'deleted';
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not delete department',
      });
      return null;
    }
  };

  const submit = async (action: () => Promise<DepartmentSettingsResult>) => {
    const result = await action();
    if (result) {
      onResolve?.(result);
    }
  };

  const onLeadSelect = (entry: ActorPickerEntry) => {
    if (entry.kind === 'actor') {
      setLeadActorId(entry.actor.id);
    }
  };

  return (
    <div className="flex flex-col gap-4" data-testid="department-settings-dialog">
      <FieldGroup className="gap-3">
        <Field data-testid={`department-settings-name-${department.id}`}>
          <FieldLabel>Name</FieldLabel>
          <Input
            value={name}
            placeholder="Department name"
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field data-testid={`department-settings-lead-${department.id}`}>
          <FieldLabel>Lead</FieldLabel>
          <ActorPicker
            groups={leadGroups}
            value={selectedLead}
            placeholder="No lead"
            testId="department-settings-lead-picker"
            onSelect={onLeadSelect}
          />
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-muted-foreground">
              A lead can be a person or an agent. Non-members join the unit as lead.
            </p>
            {leadActorId ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setLeadActorId('')}
                data-testid="department-settings-lead-clear"
              >
                Clear lead
              </Button>
            ) : null}
          </div>
          {actorsQuery.isError ? (
            <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1.5">
              <span className="min-w-0 text-destructive text-xs">
                {actorsQuery.error instanceof Error
                  ? actorsQuery.error.message
                  : 'Could not load the actor directory'}
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void actorsQuery.refetch()}
              >
                Retry
              </Button>
            </div>
          ) : null}
        </Field>
      </FieldGroup>
      {hasChildren ? (
        <p className="rounded-md border border-status-warn/40 bg-status-warn/10 px-2.5 py-2 text-status-warn text-xs leading-4">
          This unit has child units. Move or delete them before deleting this one.
        </p>
      ) : null}
      <DialogFooter>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          className="mr-auto"
          disabled={busy || hasChildren}
          data-testid={`department-settings-delete-${department.id}`}
          onClick={() => void submit(remove)}
        >
          <Trash2Icon />
          Delete
        </Button>
        <Button type="button" variant="outline" onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
        <Button type="button" disabled={busy || !name.trim()} onClick={() => void submit(save)}>
          Save
        </Button>
      </DialogFooter>
    </div>
  );
}

export function openDepartmentSettingsDialog(
  department: Department,
): Promise<DepartmentSettingsResult> {
  return dialog.open(DepartmentSettingsDialog, {
    title: `Department settings · ${department.name}`,
    testId: 'department-settings',
    className: 'sm:max-w-lg',
    data: { department },
  });
}
