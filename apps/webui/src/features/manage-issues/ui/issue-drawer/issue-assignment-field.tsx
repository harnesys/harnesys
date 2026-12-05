import type { ActorPublic, IssueAssignmentPublic } from '@harnesys/contracts';
import type { IssueRecord } from '@harnesys/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { HistoryIcon, UserRoundIcon } from 'lucide-react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ActorAvatar,
  ActorKindBadge,
  type ActorPickerEntry,
  type ActorPickerGroup,
  ActorPickerMenu,
  actorPickerGroups,
} from '@/entities/actor';
import { type Department, useDepartmentStore } from '@/entities/department';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { issueAssignmentsQuery, issueAssignmentsQueryKey, orgActorsQuery } from '@/shared/api';
import { formatDateTime, formatFullDate } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import {
  assignIssueEntry,
  type DispatchTone,
  dispatchLine,
  unassignIssueEntry,
} from '../../model/issue-assignment';

export function IssueAssignmentField({
  orgId,
  issue,
  readOnly,
  pickerOpen,
  onPickerOpenChange,
  onChanged,
}: {
  orgId: string;
  issue: IssueRecord;
  readOnly: boolean;
  pickerOpen: boolean;
  onPickerOpenChange: (open: boolean) => void;
  onChanged: () => void;
}) {
  const timeZone = useOrgTimeZone();
  const queryClient = useQueryClient();
  const actorsQuery = useQuery(orgActorsQuery(orgId));
  const departments = useDepartmentStore(useShallow((state) => state.inOrg(orgId)));
  const [pending, setPending] = useState(false);
  const ledger = useQuery(issueAssignmentsQuery(orgId, issue.id));
  const dispatch = dispatchLine(issue);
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
    const ok = await assignIssueEntry(orgId, issue.id, entry);
    setPending(false);
    if (ok) {
      refresh();
    }
  };
  const clear = (): void => {
    if (readOnly || pending) {
      return;
    }
    setPending(true);
    void unassignIssueEntry(orgId, issue.id).then((ok) => {
      setPending(false);
      if (ok) {
        refresh();
      }
    });
  };
  return (
    <div className="space-y-1.5" data-testid={`issue-assignment-${issue.id}`}>
      <div className="flex items-center justify-between gap-2">
        <Label className="font-medium text-muted-foreground text-xs">Assignee</Label>
        <div className="flex items-center gap-0.5">
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="text-muted-foreground hover:text-foreground"
                  title="Assignment history"
                  aria-label="Assignment history"
                />
              }
            >
              <HistoryIcon className="size-3.5" />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 p-2">
              <AssignmentHistory
                items={ledger.data ?? []}
                pending={ledger.isPending}
                failed={ledger.isError}
                timeZone={timeZone}
              />
            </PopoverContent>
          </Popover>
        </div>
      </div>
      <Popover open={pickerOpen} onOpenChange={onPickerOpenChange}>
        <PopoverTrigger
          disabled={readOnly || actorsQuery.isPending || pending}
          render={
            <Button
              type="button"
              variant="outline"
              className="h-auto w-full justify-start gap-2 rounded-md px-2 py-1.5"
              data-testid="issue-assignee-picker"
            />
          }
        >
          {issue.assignee ? (
            <>
              <ActorAvatar actor={issue.assignee} size="sm" />
              <span className="min-w-0 flex-1 truncate text-left text-xs">
                {issue.assignee.displayName}
              </span>
              <ActorKindBadge kind={issue.assignee.kind} />
            </>
          ) : (
            <>
              <UserRoundIcon className="size-4 shrink-0 text-muted-foreground/40" />
              <span className="min-w-0 flex-1 text-left text-muted-foreground text-xs">
                Unassigned
              </span>
            </>
          )}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 p-2">
          <ActorPickerMenu
            groups={groups}
            searchPlaceholder="Search people, agents and units"
            emptyText="No matching assignees"
            checkedIds={issue.assignee ? [issue.assignee.id] : []}
            clear={
              issue.assignee
                ? {
                    label: 'Unassign',
                    checked: false,
                    onClear: () => {
                      onPickerOpenChange(false);
                      clear();
                    },
                  }
                : undefined
            }
            onPick={(entry) => {
              onPickerOpenChange(false);
              void pick(entry);
            }}
          />
        </PopoverContent>
      </Popover>
      {issue.assignee ? (
        <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 px-0.5 text-[10px]">
          <span
            className={cn('truncate', dispatchToneClass(dispatch.tone))}
            data-testid={`issue-dispatch-${issue.id}`}
          >
            {dispatch.text}
          </span>
          {dispatch.retryAt ? (
            <span className="truncate text-muted-foreground/70">
              retry {formatDateTime(dispatch.retryAt, timeZone)}
            </span>
          ) : null}
        </p>
      ) : null}
      {issue.assignedBy ? (
        <p className="text-[10px] text-muted-foreground">
          Assigned by {issue.assignedBy.displayName}
          {issue.assignedAt ? ` at ${formatFullDate(issue.assignedAt, timeZone)}` : ''}
        </p>
      ) : null}
    </div>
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

function dispatchToneClass(tone: DispatchTone): string {
  if (tone === 'blocked') {
    return 'text-destructive';
  }
  return tone === 'agent' ? 'text-status-info' : 'text-muted-foreground';
}

function AssignmentHistory({
  items,
  pending,
  failed,
  timeZone,
}: {
  items: IssueAssignmentPublic[];
  pending: boolean;
  failed: boolean;
  timeZone: string;
}) {
  if (pending) {
    return <p className="px-1 py-2 text-muted-foreground text-xs">Loading history…</p>;
  }
  if (failed) {
    return <p className="px-1 py-2 text-destructive text-xs">Could not load assignment history.</p>;
  }
  if (items.length === 0) {
    return <p className="px-1 py-2 text-muted-foreground text-xs">No assignment changes yet.</p>;
  }
  return (
    <ol className="flex max-h-72 flex-col gap-2 overflow-y-auto">
      {[...items].reverse().map((item) => (
        <li
          key={item.id}
          className="flex min-w-0 flex-col gap-0.5 border-border/40 border-b pb-1.5"
        >
          <span className="flex min-w-0 flex-wrap items-center gap-1 text-xs">
            <span className="text-muted-foreground">{item.from?.displayName ?? 'Unassigned'}</span>
            <span className="text-muted-foreground/60">→</span>
            <span className="font-medium">{item.to?.displayName ?? 'Unassigned'}</span>
            <span className="rounded bg-muted px-1 font-mono text-[9px] text-muted-foreground uppercase">
              {item.reason}
            </span>
          </span>
          <span className="text-[10px] text-muted-foreground">
            {item.by ? `by ${item.by.displayName} · ` : ''}
            {formatFullDate(item.createdAt, timeZone)}
          </span>
          {item.note ? (
            <span className="break-words text-[10px] text-muted-foreground italic">
              {item.note}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
