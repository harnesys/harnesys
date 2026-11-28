import type { GuardCheckType, GuardOnFail, RuleGuard } from '@harnesys/contracts';

export interface GuardFailure {
  reason: string;
  onFail: GuardOnFail;
}

export interface GuardContext {
  sourceId: string | null;
  branch: string | null;
  labels: string[];
  hasOpenBlockers: boolean;
  labelExists: (id: string) => boolean;
}

const DEFAULT_REASON: Record<GuardCheckType, string> = {
  has_source: 'a source repository is required',
  has_branch: 'a branch is required',
  has_label: 'a required label is missing',
  has_not_label: 'a forbidden label is present',
  no_open_blockers: 'open blockers must be resolved first',
};

function checkPasses(guard: RuleGuard, ctx: GuardContext): boolean {
  switch (guard.check.type) {
    case 'has_source':
      return ctx.sourceId !== null;
    case 'has_branch':
      return ctx.branch !== null && ctx.branch.trim() !== '';
    case 'has_label':
      return ctx.labelExists(guard.check.labelId) && ctx.labels.includes(guard.check.labelId);
    case 'has_not_label':
      return ctx.labelExists(guard.check.labelId) && !ctx.labels.includes(guard.check.labelId);
    case 'no_open_blockers':
      return !ctx.hasOpenBlockers;
  }
}

export function evaluateGuards(guards: RuleGuard[], ctx: GuardContext): GuardFailure[] {
  const failures: GuardFailure[] = [];
  for (const guard of guards) {
    if (checkPasses(guard, ctx)) {
      continue;
    }
    failures.push({
      reason: guard.reason ?? DEFAULT_REASON[guard.check.type],
      onFail: guard.onFail,
    });
  }
  return failures;
}

export function blockingFailures(failures: GuardFailure[]): GuardFailure[] {
  return failures.filter(
    (failure) => failure.onFail === 'block' || failure.onFail === 'needs_owner',
  );
}

export function skipFailures(failures: GuardFailure[]): GuardFailure[] {
  return failures.filter((failure) => failure.onFail === 'skip');
}

export function joinGuardReasons(failures: GuardFailure[]): string {
  return failures.map((failure) => failure.reason).join('; ');
}
