import { type RunCapacityScopeKind, runCapacityBlockedReason } from '@harnesys/contracts';

export interface RunCapacityScope {
  kind: RunCapacityScopeKind;
  id: string;
  label: string;
  limit: number | null;
}

export interface RunScopeUsage {
  busy: number;
  queued: number;
}

export type RunCapacityUsage = Record<RunCapacityScopeKind, RunScopeUsage>;

export interface RunCapacityInput {
  limits: RunCapacityScope[];
  usage: RunCapacityUsage;
}

export type RunCapacityDecision =
  | { kind: 'allowed' }
  | {
      kind: 'queued';
      scope: RunCapacityScope;
      limit: number;
      usage: number;
      position: number;
      reason: string;
    };

const SCOPE_NARROWNESS: RunCapacityScopeKind[] = ['column', 'board', 'agent', 'organization'];

export function isScopeFull(limit: number | null, usage: number): boolean {
  return limit !== null && usage >= limit;
}

export function columnScopeId(boardId: string, statusKey: string): string {
  return `${boardId}:${statusKey}`;
}

export function evaluateRunCapacity(input: RunCapacityInput): RunCapacityDecision {
  const blocking = input.limits.flatMap((scope) => {
    if (scope.limit === null) {
      return [];
    }
    const busy = input.usage[scope.kind].busy;
    return isScopeFull(scope.limit, busy) ? [{ scope, limit: scope.limit, busy }] : [];
  });
  blocking.sort(
    (left, right) =>
      left.limit - left.busy - (right.limit - right.busy) ||
      SCOPE_NARROWNESS.indexOf(left.scope.kind) - SCOPE_NARROWNESS.indexOf(right.scope.kind),
  );
  const blocked = blocking[0];
  if (blocked === undefined) {
    return { kind: 'allowed' };
  }
  const position = input.usage[blocked.scope.kind].queued + 1;
  return {
    kind: 'queued',
    scope: blocked.scope,
    limit: blocked.limit,
    usage: blocked.busy,
    position,
    reason: runCapacityBlockedReason({
      scopeKind: blocked.scope.kind,
      scopeLabel: blocked.scope.label,
      limit: blocked.limit,
      usage: blocked.busy,
      position,
    }),
  };
}
