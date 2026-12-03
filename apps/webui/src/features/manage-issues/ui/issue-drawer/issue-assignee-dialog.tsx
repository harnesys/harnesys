import type { ActorPublic } from '@harnesys/contracts';
import type { IssueRecord } from '@harnesys/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ActorPicker,
  type ActorPickerEntry,
  type ActorPickerGroup,
  actorPickerGroups,
} from '@/entities/actor';
import { type Department, useDepartmentStore } from '@/entities/department';
import { issueAssignmentsQueryKey, orgActorsQuery } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Spinner } from '@/shared/ui/spinner';
import { assignIssueEntry, unassignIssueEntry } from '../../model/issue-assignment';
import { errorMessage } from '../../model/issue-errors';

export function IssueAssigneeDialog({
  orgId,
  issue,
  open,
  readOnly,
  onOpenChange,
  onChanged,
}: {
  orgId: string;
  issue: IssueRecord;
  open: boolean;
  readOnly: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const actorsQuery = useQuery(orgActorsQuery(orgId));
  const departments = useDepartmentStore(useShallow((state) => state.inOrg(orgId)));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const groups = pickerGroups(actorsQuery.data?.items ?? [], departments);
  const refresh = () => {
    void queryClient.invalidateQueries({
      queryKey: issueAssignmentsQueryKey(orgId, issue.id),
    });
    onChanged();
  };
  const pick = async (entry: ActorPickerEntry): Promise<void> => {
    if (readOnly || pending) {
      return;
    }
    setPending(true);
    setError(null);
    const ok = await assignIssueEntry(orgId, issue.id, entry);
    setPending(false);
    if (ok) {
      refresh();
      onOpenChange(false);
    } else {
      setError('The assignee was not changed. Check the error toast for details.');
    }
  };
  const clear = async (): Promise<void> => {
    if (readOnly || pending) {
      return;
    }
    setPending(true);
    setError(null);
    const ok = await unassignIssueEntry(orgId, issue.id);
    setPending(false);
    if (ok) {
      refresh();
      onOpenChange(false);
    } else {
      setError('The assignee was not cleared. Check the error toast for details.');
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="issue-assignee-dialog">
        <DialogHeader>
          <DialogTitle>Assign issue</DialogTitle>
          <DialogDescription>
            Pick a person, an agent, or a unit. A unit entry routes to its current lead; the lead is
            resolved by the server when you save.
          </DialogDescription>
        </DialogHeader>
        {readOnly ? (
          <p className="text-muted-foreground text-xs">
            This board is archived; assignment is read-only.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {actorsQuery.isError ? (
              <p className="text-destructive text-xs">{errorMessage(actorsQuery.error)}</p>
            ) : null}
            <ActorPicker
              groups={groups}
              value={issue.assignee}
              searchPlaceholder="Search people, agents and units"
              emptyText="No matching assignees"
              disabled={pending || actorsQuery.isPending}
              testId="issue-assignee-picker"
              onSelect={(entry) => void pick(entry)}
            />
            {pending ? (
              <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
                <Spinner className="size-3.5" /> Saving assignment…
              </p>
            ) : null}
            {error ? <p className="text-destructive text-xs">{error}</p> : null}
            {issue.assignee ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-fit text-destructive hover:text-destructive"
                disabled={pending}
                data-testid="issue-assignee-clear"
                onClick={() => void clear()}
              >
                Unassign
              </Button>
            ) : null}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function pickerGroups(
  actors: readonly ActorPublic[],
  departments: readonly Department[],
): ActorPickerGroup[] {
  return actorPickerGroups(
    actors,
    departments.map((department) => ({
      id: department.id,
      name: department.name,
      departmentKind: department.kind,
      leadName: department.lead?.displayName ?? null,
    })),
  ).map((group) => ({
    ...group,
    entries: group.entries.map((entry) =>
      entry.kind === 'actor' && !entry.actor.assignable
        ? { ...entry, disabledReason: 'Only active actors can be assigned' }
        : entry,
    ),
  }));
}
