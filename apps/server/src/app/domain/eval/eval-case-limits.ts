import type { EvalCaseLimits, EvalRunStats } from '@harnesys/contracts';

export type EvalCaseLimitName = 'maxSteps' | 'maxCostUsd';

export interface EvalCaseLimitViolation {
  limit: EvalCaseLimitName;
  actual: number;
  allowed: number;
}

/**
 * Live case-limit guard for streamed runner events.
 *
 * Accounting matches `EvalRunStats`:
 * - `maxSteps` counts `usage` events (one per model call) in `stats.steps`.
 * - `maxCostUsd` is the cumulative USD cost reported by `usage` events.
 * - `maxWallTimeMs` is enforced by the coordinator timeout, not here.
 *
 * A limit is exceeded strictly above the configured maximum (`>`), matching
 * the `limits` checker criterion. Unavailable/null cost cannot be guarded live;
 * cost limits are only evaluated once cost is known.
 */
export function exceededEvalCaseLimit(
  stats: Pick<EvalRunStats, 'steps' | 'costUsd'>,
  limits: EvalCaseLimits | null | undefined,
): EvalCaseLimitViolation | null {
  if (limits === null || limits === undefined) {
    return null;
  }
  if (limits.maxSteps !== undefined && stats.steps > limits.maxSteps) {
    return { limit: 'maxSteps', actual: stats.steps, allowed: limits.maxSteps };
  }
  if (
    limits.maxCostUsd !== undefined &&
    stats.costUsd !== null &&
    Number.isFinite(stats.costUsd) &&
    stats.costUsd > limits.maxCostUsd
  ) {
    return { limit: 'maxCostUsd', actual: stats.costUsd, allowed: limits.maxCostUsd };
  }
  return null;
}
