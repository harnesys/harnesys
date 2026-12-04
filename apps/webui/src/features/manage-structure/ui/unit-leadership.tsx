import type { ActorPublic } from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  ActorAvatar,
  ActorPicker,
  type ActorPickerEntry,
  actorPickerGroups,
} from '@/entities/actor';
import type { Department } from '@/entities/department';
import { updateDepartment } from '@/features/manage-department';
import { Button } from '@/shared/ui/button';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { departmentActionError } from '../model/structure-errors';

export function UnitLeadership({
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
  const groups = actorPickerGroups(actors).map((group) => ({
    ...group,
    entries: group.entries.map((entry) =>
      entry.kind === 'actor' && entry.actor.status !== 'active'
        ? { ...entry, disabledReason: 'Only active actors can lead a unit' }
        : entry,
    ),
  }));
  const saveLead = useMutation({
    mutationFn: (leadActorId: string | null) =>
      updateDepartment(queryClient, orgId, department.id, { leadActorId }),
    onSuccess: () => setError(null),
    onError: (err: unknown) => {
      setError(departmentActionError(err, departments, 'Could not change the lead'));
    },
  });
  const onSelect = (entry: ActorPickerEntry) => {
    if (entry.kind === 'actor') {
      saveLead.mutate(entry.actor.id);
    }
  };
  return (
    <div className="flex flex-col gap-3" data-testid="structure-unit-leadership">
      <div className="flex min-w-0 items-center gap-3 rounded-xl border bg-card px-3 py-3">
        {department.lead ? (
          <>
            <ActorAvatar actor={department.lead} size="lg" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium text-sm">{department.lead.displayName}</span>
              <span className="text-muted-foreground text-xs">
                {department.lead.kind === 'agent' ? 'Agent' : 'Person'} · unit lead
              </span>
            </span>
          </>
        ) : (
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium text-sm text-status-warn">No lead assigned</span>
            <span className="text-muted-foreground text-xs leading-5">
              Set a lead so accountability and escalation have someone to reach.
            </span>
          </span>
        )}
        {canManage && department.lead ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="shrink-0 text-muted-foreground"
            disabled={saveLead.isPending}
            onClick={() => saveLead.mutate(null)}
          >
            Clear
          </Button>
        ) : null}
      </div>
      {canManage ? (
        <ActorPicker
          groups={groups}
          value={department.lead}
          placeholder={department.lead ? 'Change lead' : 'Choose a lead'}
          testId="structure-unit-lead-picker"
          onSelect={onSelect}
        />
      ) : null}
      {error ? <SettingsErrorBanner message={error} testId="structure-lead-error" /> : null}
    </div>
  );
}
