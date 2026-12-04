import type {
  ActorPublic,
  EscalationEventKind,
  EscalationPolicyPublic,
  EscalationStepPublic,
  EscalationTarget,
} from '@harnesys/contracts';
import { ArrowRightIcon, BellRingIcon } from 'lucide-react';
import { actorStatusLabel } from '@/entities/actor';
import type { Department } from '@/entities/department';
import {
  escalationEventLabel,
  escalationStepActionLabel,
  escalationTargetKindLabel,
  formatEscalationOffset,
} from '@/entities/escalation';
import { cn } from '@/shared/lib/utils';
import { EntityCard, EntityCardAction } from '@/shared/ui/entity-card';
import { EntityMark } from '@/shared/ui/entity-tile';
import { StatusDot, type StatusDotTone } from '@/shared/ui/status-dot';
import type { InheritedPolicy } from '../model/escalation-scope';

const CARD_VISIBLE_STEPS = 6;

interface PolicyCardProps {
  event: EscalationEventKind;
  policy: EscalationPolicyPublic | null;
  inherited: InheritedPolicy | null;
  canManage: boolean;
  departments: readonly Department[];
  actors: readonly ActorPublic[];
  onOpen: () => void;
}

export function PolicyCard({
  event,
  policy,
  inherited,
  canManage,
  departments,
  actors,
  onOpen,
}: PolicyCardProps) {
  const effective = policy ?? inherited?.policy ?? null;
  const openable = canManage || policy !== null;
  const action = actionLabel(policy, inherited, canManage);
  return (
    <EntityCard
      testId={`escalation-policy-card-${event}`}
      icon={
        <EntityMark size="sm" color="#F59E0B" className="[&_svg]:size-4" icon={<BellRingIcon />} />
      }
      title={escalationEventLabel(event)}
      status={
        <StatusDot tone={statusTone(policy, inherited)} label={statusLabel(policy, inherited)} />
      }
      subtitle={sourceText(policy, inherited)}
      description={effective === null ? emptyHint(canManage) : undefined}
      onOpen={openable ? onOpen : undefined}
      footerStart={
        effective ? `${effective.steps.length} step${effective.steps.length === 1 ? '' : 's'}` : ''
      }
      action={
        action && openable ? <EntityCardAction onClick={onOpen}>{action}</EntityCardAction> : null
      }
    >
      {effective ? (
        <StepList
          steps={effective.steps}
          muted={policy === null}
          departments={departments}
          actors={actors}
        />
      ) : null}
    </EntityCard>
  );
}

function emptyHint(canManage: boolean): string {
  if (canManage) {
    return 'Nothing runs for this event yet.';
  }
  return 'Nothing runs for this event yet. Ask an owner to add a policy.';
}

function actionLabel(
  policy: EscalationPolicyPublic | null,
  inherited: InheritedPolicy | null,
  canManage: boolean,
): string | null {
  if (policy) {
    return canManage ? 'Configure' : 'View';
  }
  if (!canManage) {
    return null;
  }
  return inherited ? 'Override' : 'Add policy';
}

function statusTone(
  policy: EscalationPolicyPublic | null,
  inherited: InheritedPolicy | null,
): StatusDotTone {
  if (policy) {
    return policy.enabled ? 'ok' : 'warn';
  }
  return inherited ? 'info' : 'off';
}

function statusLabel(
  policy: EscalationPolicyPublic | null,
  inherited: InheritedPolicy | null,
): string {
  if (policy) {
    return policy.enabled ? 'Enabled' : 'Paused';
  }
  if (inherited) {
    return `Inherited from ${inherited.sourceName}`;
  }
  return 'Not configured';
}

function sourceText(
  policy: EscalationPolicyPublic | null,
  inherited: InheritedPolicy | null,
): string | undefined {
  if (policy) {
    return policy.name;
  }
  return inherited ? `Inherited from ${inherited.sourceName}` : undefined;
}

function StepList({
  steps,
  muted,
  departments,
  actors,
}: {
  steps: readonly EscalationStepPublic[];
  muted: boolean;
  departments: readonly Department[];
  actors: readonly ActorPublic[];
}) {
  const visible = steps.slice(0, CARD_VISIBLE_STEPS);
  const hidden = steps.length - visible.length;
  return (
    <ol
      className={cn('flex flex-col gap-1 text-xs', muted && 'opacity-70')}
      data-testid="escalation-policy-steps"
    >
      {visible.map((step, index) => (
        <li key={step.id} className="flex min-w-0 items-center gap-2">
          <span className="w-3 shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
            {index + 1}
          </span>
          <span className="shrink-0 text-muted-foreground">
            {formatEscalationOffset(step.afterMinutes)}
          </span>
          <ArrowRightIcon className="size-3 shrink-0 text-muted-foreground/60" />
          <span className="shrink-0 font-medium">{escalationStepActionLabel(step)}</span>
          <span className="truncate text-muted-foreground">
            {targetLabel(step, departments, actors)}
          </span>
          <StepTargetWarning step={step} actors={actors} />
        </li>
      ))}
      {hidden > 0 ? <li className="text-[11px] text-muted-foreground">+{hidden} more</li> : null}
    </ol>
  );
}

function StepTargetWarning({
  step,
  actors,
}: {
  step: EscalationStepPublic;
  actors: readonly ActorPublic[];
}) {
  const target = step.target;
  if (target.kind !== 'actor') {
    return null;
  }
  const actor = actors.find((item) => item.id === target.actorId);
  if (!actor || actor.status === 'active') {
    return null;
  }
  return (
    <span
      className={cn(
        'shrink-0 font-medium text-[10px]',
        actor.status === 'departed' ? 'text-status-danger' : 'text-status-warn',
      )}
      title={`${actor.displayName} is ${actorStatusLabel(actor.status).toLowerCase()}; this step will not reach them`}
      data-testid={`escalation-step-target-${actor.status}`}
    >
      {actorStatusLabel(actor.status)}
    </span>
  );
}

function targetLabel(
  step: EscalationStepPublic,
  departments: readonly Department[],
  actors: readonly ActorPublic[],
): string {
  const base = escalationTargetKindLabel(step.target.kind).toLowerCase();
  return `${base}${targetQualifier(step.target, departments, actors)}`;
}

function targetQualifier(
  target: EscalationTarget,
  departments: readonly Department[],
  actors: readonly ActorPublic[],
): string {
  switch (target.kind) {
    case 'org-role':
      return `: ${target.role}`;
    case 'department-lead':
    case 'department-members':
      return `: ${departmentName(departments, target.departmentId)}`;
    case 'lead-chain':
      return target.departmentId === null || target.departmentId === undefined
        ? ''
        : `: ${departmentName(departments, target.departmentId)}`;
    case 'actor': {
      const actor = actors.find((item) => item.id === target.actorId);
      return actor ? `: ${actor.displayName}` : '';
    }
    default:
      return '';
  }
}

function departmentName(departments: readonly Department[], departmentId: string): string {
  return departments.find((item) => item.id === departmentId)?.name ?? 'a unit';
}
