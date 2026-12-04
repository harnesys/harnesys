import {
  BellRingIcon,
  BotIcon,
  Building2Icon,
  CircleDotIcon,
  MessageSquareIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import {
  getMemberDepartureImpact,
  type MemberDepartureImpact,
  removeMember,
} from '@/shared/api/members';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import {
  type ImpactConfirmData,
  ImpactConfirmDialog,
  type ImpactRow,
} from './impact-confirm-dialog';

interface RemoveMemberTarget {
  userId: string;
  name: string;
  login: string;
  isSelf: boolean;
}

export function openRemoveMemberDialog(
  orgId: string,
  member: RemoveMemberTarget,
): Promise<boolean | null> {
  return dialog.open<boolean, ImpactConfirmData<MemberDepartureImpact>>(RemoveMemberImpactDialog, {
    title: `Remove ${member.name} from the organization?`,
    description:
      'Their membership ends now; the account and history stay. Re-inviting restores access.',
    data: {
      orgId,
      testId: 'remove-member',
      queryKey: ['orgs', orgId, 'members', member.userId, 'departure-impact'],
      query: () => getMemberDepartureImpact(orgId, member.userId),
      rows: (impact) => impactRows(impact, member),
      confirm: (acknowledge) => removeMember(orgId, member.userId, acknowledge),
      confirmLabel: member.isSelf ? 'Remove my access' : 'Remove member',
      pendingLabel: 'Removing...',
      noImpactText: 'No open work or responsibilities tied to this person in this organization.',
      footnote:
        'Access to this organization ends immediately. If they belong to other organizations on this server, they stay signed in there; removing them from the last one signs them out everywhere.',
    },
    className: 'sm:max-w-lg',
  });
}

function RemoveMemberImpactDialog(
  props: DialogComponentProps<boolean, ImpactConfirmData<MemberDepartureImpact>>,
) {
  return <ImpactConfirmDialog {...props} />;
}

function impactRows(
  impact: MemberDepartureImpact | undefined,
  member: RemoveMemberTarget,
): ImpactRow[] {
  if (!impact) {
    return [];
  }
  const rows = [];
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
