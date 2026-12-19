import type { Logger } from '@harnesys/brix';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';

export function warnBoardRuleStop(
  log: Logger,
  orgId: string,
  boardId: string,
  resolved: ResolvedFire,
): void {
  if (resolved.stop === null) {
    return;
  }
  log.warn(
    { orgId, boardId, reason: resolved.stop.reason, statusKey: resolved.stop.statusKey },
    'board rule cascade stopped',
  );
}
