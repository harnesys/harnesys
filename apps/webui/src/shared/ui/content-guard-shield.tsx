import {
  type GuardPolicy,
  type GuardScopeContext,
  type GuardScopeTarget,
  resolveGuardPolicy,
} from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheckIcon, ShieldOffIcon } from 'lucide-react';
import { contentGuardStatusQuery } from '@/shared/api/content-guard';
import { cn } from '@/shared/lib/utils';

export type ContentGuardBadgeState = 'protected' | 'disabled';

function sameTarget(left: GuardScopeTarget, right: GuardScopeTarget): boolean {
  if (left.kind !== right.kind) {
    return false;
  }
  if (left.kind === 'agent' && right.kind === 'agent') {
    return left.agentId === right.agentId;
  }
  if (left.kind === 'trigger' && right.kind === 'trigger') {
    return left.triggerId === right.triggerId;
  }
  if (left.kind === 'thread' && right.kind === 'thread') {
    return left.threadId === right.threadId;
  }
  return false;
}

function contextOf(target: GuardScopeTarget): GuardScopeContext {
  if (target.kind === 'agent') {
    return { agentId: target.agentId };
  }
  if (target.kind === 'trigger') {
    return { triggerId: target.triggerId };
  }
  return { threadId: target.threadId };
}

/**
 * Indicator state for an avatar:
 * - `protected`: the effective guard for this scope is enabled
 * - `disabled`: the organization guard is enabled but this scope has an override turning it off
 * - `null`: no indicator (no override for this scope, or guard is off and this scope does not enable it)
 *
 * Passing no target reads the organization-level switch.
 */
export function contentGuardBadgeState(
  policy: GuardPolicy | undefined,
  target?: GuardScopeTarget,
): ContentGuardBadgeState | null {
  if (policy === undefined) {
    return null;
  }
  if (target === undefined) {
    return policy.enabled ? 'protected' : null;
  }
  if (!policy.overrides.some((override) => sameTarget(override.target, target))) {
    return null;
  }
  const effective = resolveGuardPolicy(policy, contextOf(target)).policy;
  if (effective.enabled) {
    return 'protected';
  }
  return policy.enabled ? 'disabled' : null;
}

export function useContentGuardBadge(
  orgId: string | null | undefined,
  target?: GuardScopeTarget,
): ContentGuardBadgeState | null {
  const status = useQuery({
    ...contentGuardStatusQuery(orgId ?? ''),
    enabled: Boolean(orgId),
  });
  return contentGuardBadgeState(status.data?.policy, target);
}

function targetLabel(target: GuardScopeTarget | undefined): string {
  if (target === undefined) {
    return 'organization';
  }
  if (target.kind === 'agent') {
    return 'agent';
  }
  if (target.kind === 'trigger') {
    return 'trigger';
  }
  return 'thread';
}

export function ContentGuardShield({
  orgId,
  target,
  className,
  iconClassName,
}: {
  orgId: string | null | undefined;
  target?: GuardScopeTarget;
  className?: string;
  iconClassName?: string;
}) {
  const state = useContentGuardBadge(orgId, target);
  if (state === null) {
    return null;
  }
  const label =
    state === 'protected'
      ? `Content guard is enabled for this ${targetLabel(target)}`
      : `Content guard is disabled for this ${targetLabel(target)} by a scoped override`;
  const Icon = state === 'protected' ? ShieldCheckIcon : ShieldOffIcon;
  return (
    <span
      title={label}
      aria-label={label}
      data-content-guard={state}
      data-testid="content-guard-shield"
      className={cn(
        'pointer-events-none inline-flex items-center justify-center rounded-full border border-border/60 bg-sidebar p-[1px] shadow-sm',
        state === 'protected' ? 'text-emerald-500' : 'text-muted-foreground',
        className,
      )}
    >
      <Icon className={cn('size-2.5', iconClassName)} strokeWidth={2.5} aria-hidden />
    </span>
  );
}
