import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BellRingIcon,
  BotIcon,
  Building2Icon,
  CircleDotIcon,
  MessageSquareIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import {
  getMemberDepartureImpact,
  type MemberDepartureImpact,
  removeMember,
} from '@/shared/api/members';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';
import { FieldLabel } from '@/shared/ui/field';
import { RowListSkeleton } from '@/shared/ui/settings-kit';

interface RemoveMemberTarget {
  userId: string;
  name: string;
  login: string;
  isSelf: boolean;
}

interface RemoveMemberData {
  orgId: string;
  member: RemoveMemberTarget;
}

export function openRemoveMemberDialog(
  orgId: string,
  member: RemoveMemberTarget,
): Promise<boolean | null> {
  return dialog.open<boolean, RemoveMemberData>(RemoveMemberImpactDialog, {
    title: `Remove ${member.name} from the organization?`,
    description:
      'Their membership ends now; the account and history stay. Re-inviting restores access.',
    data: { orgId, member },
    className: 'sm:max-w-lg',
  });
}

function departureImpactQueryKey(orgId: string, userId: string) {
  return ['orgs', orgId, 'members', userId, 'departure-impact'] as const;
}

function RemoveMemberImpactDialog({
  onResolve,
  data,
}: DialogComponentProps<boolean, RemoveMemberData>) {
  const orgId = data?.orgId ?? '';
  const member = data?.member;
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const impact = useQuery({
    queryKey: departureImpactQueryKey(orgId, member?.userId ?? ''),
    queryFn: () => getMemberDepartureImpact(orgId, member?.userId ?? ''),
    enabled: Boolean(orgId && member),
  });
  const remove = useMutation({
    mutationFn: (acknowledge: boolean) => removeMember(orgId, member?.userId ?? '', acknowledge),
    onSuccess: () => onResolve?.(true),
    onError: async (err: Error) => {
      setError(err.message);
      setAcknowledged(false);
      await queryClient.invalidateQueries({
        queryKey: departureImpactQueryKey(orgId, member?.userId ?? ''),
      });
    },
  });
  if (!member) {
    return null;
  }
  if (impact.isLoading) {
    return (
      <>
        <RowListSkeleton rows={3} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onResolve?.(false)}>
            Cancel
          </Button>
        </DialogFooter>
      </>
    );
  }
  if (impact.isError) {
    return (
      <>
        <p className="text-destructive text-sm" data-testid="remove-member-impact-error">
          Could not check consequences: {impact.error.message}
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onResolve?.(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate(false)}
          >
            Remove anyway
          </Button>
        </DialogFooter>
      </>
    );
  }
  const rows = impactRows(impact.data, member);
  const hasConsequences = rows.length > 0;
  return (
    <>
      <div className="flex flex-col gap-3" data-testid="remove-member-impact">
        {rows.map((row) => (
          <div
            key={row.key}
            className="flex min-w-0 items-start gap-2.5 rounded-md border border-border/50 px-2.5 py-2"
          >
            <span className="mt-0.5 text-muted-foreground" aria-hidden="true">
              {row.icon}
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="text-sm leading-5">{row.title}</p>
              {row.detail ? (
                <p className="truncate text-muted-foreground text-xs leading-4">{row.detail}</p>
              ) : null}
            </div>
          </div>
        ))}
        {!hasConsequences ? (
          <p className="text-muted-foreground text-sm" data-testid="remove-member-no-impact">
            No open work or responsibilities tied to this person in this organization.
          </p>
        ) : null}
        <p className="text-muted-foreground text-xs leading-4">
          Access to this organization ends immediately. If they belong to other organizations on
          this server, they stay signed in there; removing them from the last one signs them out
          everywhere.
        </p>
        {error ? (
          <p className="text-destructive text-sm" data-testid="remove-member-error">
            {error}
          </p>
        ) : null}
        {hasConsequences ? (
          <div className="flex items-start gap-2" data-testid="remove-member-acknowledge">
            <Checkbox
              id="remove-member-acknowledge"
              className="mt-0.5"
              checked={acknowledged}
              onCheckedChange={(checked) => setAcknowledged(checked === true)}
            />
            <FieldLabel htmlFor="remove-member-acknowledge" className="text-sm leading-5">
              I understand these consequences and want to remove this member.
            </FieldLabel>
          </div>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.(false)}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={remove.isPending || (hasConsequences && !acknowledged)}
          data-testid="remove-member-confirm"
          onClick={() => remove.mutate(hasConsequences)}
        >
          {confirmLabel(member, remove.isPending)}
        </Button>
      </DialogFooter>
    </>
  );
}

interface ImpactRow {
  key: string;
  icon: ReactNode;
  title: string;
  detail: string | null;
}

function confirmLabel(member: RemoveMemberTarget, pending: boolean): string {
  if (pending) {
    return 'Removing...';
  }
  return member.isSelf ? 'Remove my access' : 'Remove member';
}

function impactRows(
  impact: MemberDepartureImpact | undefined,
  member: RemoveMemberTarget,
): ImpactRow[] {
  if (!impact) {
    return [];
  }
  const rows: ImpactRow[] = [];
  if (member.isSelf) {
    rows.push({
      key: 'self',
      icon: <TriangleAlertIcon className="size-4" />,
      title: 'You are removing your own access to this organization.',
      detail: null,
    });
  }
  if (impact.units.length > 0) {
    const leads = impact.units.filter((unit) => unit.role === 'lead');
    rows.push({
      key: 'units',
      icon: <Building2Icon className="size-4" />,
      title: `Unit memberships end: ${impact.units.map((unit) => unit.name).join(', ')}`,
      detail:
        leads.length > 0
          ? `Lead of ${leads.map((unit) => unit.name).join(', ')}; a deputy is promoted automatically when one exists.`
          : null,
    });
  }
  if (impact.openAssignments > 0) {
    rows.push({
      key: 'assignments',
      icon: <CircleDotIcon className="size-4" />,
      title: `${impact.openAssignments} open card${impact.openAssignments === 1 ? '' : 's'} become unassigned.`,
      detail: null,
    });
  }
  if (impact.ownedAgents.length > 0) {
    rows.push({
      key: 'agents',
      icon: <BotIcon className="size-4" />,
      title: `${impact.ownedAgents.length} agent${impact.ownedAgents.length === 1 ? '' : 's'} keep a departed owner.`,
      detail: `Ownership is not transferred: ${impact.ownedAgents.map((agent) => agent.name).join(', ')}`,
    });
  }
  if (impact.chatThreads > 0) {
    rows.push({
      key: 'threads',
      icon: <MessageSquareIcon className="size-4" />,
      title: `Removed from ${impact.chatThreads} chat${impact.chatThreads === 1 ? '' : 's'}.`,
      detail:
        impact.ownedChatThreads > 0
          ? `Another active member is promoted to owner in ${impact.ownedChatThreads} of them.`
          : null,
    });
  }
  if (impact.escalationSteps.length > 0) {
    rows.push({
      key: 'escalations',
      icon: <BellRingIcon className="size-4" />,
      title: `${impact.escalationSteps.length} escalation step${impact.escalationSteps.length === 1 ? '' : 's'} still target this person.`,
      detail: `They fail when they fire until reassigned: ${impact.escalationSteps.map((step) => step.policyName).join(', ')}`,
    });
  }
  return rows;
}
