import type { ActorPublic } from '@harnesys/contracts';
import {
  BellRingIcon,
  Building2Icon,
  CircleDotIcon,
  MessageSquareIcon,
  NetworkIcon,
  PlayCircleIcon,
  UsersIcon,
} from 'lucide-react';
import { deleteAgent } from '@/features/manage-agent/model/delete-agent';
import { type AgentDeletionImpact, getAgentDeletionImpact } from '@/shared/api/agents';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import {
  type ImpactConfirmData,
  ImpactConfirmDialog,
  type ImpactRow,
} from './impact-confirm-dialog';

export function removableAgent(actor: ActorPublic, canManageAgents: boolean): boolean {
  return (
    canManageAgents &&
    actor.kind === 'agent' &&
    actor.status !== 'departed' &&
    actor.agentId !== null
  );
}

export function openRemoveAgentDialog(orgId: string, actor: ActorPublic): Promise<boolean | null> {
  if (actor.kind !== 'agent' || actor.agentId === null || !removableAgent(actor, true)) {
    return Promise.resolve(null);
  }
  const target = { agentId: actor.agentId, name: actor.displayName };
  return dialog.open<boolean, ImpactConfirmData<AgentDeletionImpact>>(RemoveAgentImpactDialog, {
    title: `Remove ${target.name} from the organization?`,
    description:
      "The agent's configuration and its own chats are deleted. Shared group history stays.",
    data: {
      orgId,
      testId: 'remove-agent',
      queryKey: ['orgs', orgId, 'agents', target.agentId, 'deletion-impact'],
      query: () => getAgentDeletionImpact(orgId, target.agentId),
      rows: impactRows,
      confirm: () => deleteAgent(orgId, target.agentId),
      confirmLabel: 'Remove agent',
      pendingLabel: 'Removing...',
      noImpactText: 'Nothing in this organization is tied to this agent.',
      footnote:
        'The agent stops responding everywhere. Threads it owned are deleted with their history; group chats keep their messages.',
    },
    className: 'sm:max-w-lg',
  });
}

function RemoveAgentImpactDialog(
  props: DialogComponentProps<boolean, ImpactConfirmData<AgentDeletionImpact>>,
) {
  return <ImpactConfirmDialog {...props} />;
}

function countLabel(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function impactRows(impact: AgentDeletionImpact | undefined): ImpactRow[] {
  if (!impact) {
    return [];
  }
  const rows: ImpactRow[] = [];
  if (impact.units.length > 0) {
    rows.push({
      key: 'units',
      icon: <Building2Icon className="size-4" />,
      title: `Unit memberships end: ${impact.units.map((unit) => unit.name).join(', ')}`,
      detail: null,
    });
  }
  if (impact.openAssignments > 0) {
    rows.push({
      key: 'assignments',
      icon: <CircleDotIcon className="size-4" />,
      title: `${countLabel(impact.openAssignments, 'open card')} become unassigned.`,
      detail: null,
    });
  }
  if (impact.activeRuns > 0) {
    rows.push({
      key: 'runs',
      icon: <PlayCircleIcon className="size-4" />,
      title: `${countLabel(impact.activeRuns, 'active run')} are cancelled.`,
      detail: null,
    });
  }
  if (impact.ownThreads > 0) {
    rows.push({
      key: 'own-threads',
      icon: <MessageSquareIcon className="size-4" />,
      title: `${countLabel(impact.ownThreads, 'chat')} with this agent are deleted with their history.`,
      detail: null,
    });
  }
  if (impact.groupThreads > 0) {
    rows.push({
      key: 'group-threads',
      icon: <UsersIcon className="size-4" />,
      title: `Removed from ${countLabel(impact.groupThreads, 'group chat')}; the messages stay.`,
      detail: null,
    });
  }
  if (impact.subagents.length > 0) {
    rows.push({
      key: 'subagents',
      icon: <NetworkIcon className="size-4" />,
      title: `${countLabel(impact.subagents.length, 'subagent')} stay without a parent: ${impact.subagents.map((agent) => agent.name).join(', ')}`,
      detail: null,
    });
  }
  if (impact.escalationSteps.length > 0) {
    rows.push({
      key: 'escalations',
      icon: <BellRingIcon className="size-4" />,
      title: `${countLabel(impact.escalationSteps.length, 'escalation step')} still target this agent.`,
      detail: `They fail when they fire until reassigned: ${impact.escalationSteps.map((step) => step.policyName).join(', ')}`,
    });
  }
  return rows;
}
