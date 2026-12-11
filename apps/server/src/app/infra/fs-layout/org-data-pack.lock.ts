import { randomUUID } from 'node:crypto';
import type { AcquireSourcePathLockInput } from '../../domain/source/path-lock.ts';
import { SOURCE_PATH_LOCK_HEARTBEAT_MS } from '../../domain/source/path-lock.ts';
import type { OrgDataPackContext } from './org-data-pack.types.ts';

export async function withBackupLock<T>(
  ctx: OrgDataPackContext,
  orgId: string,
  work: () => Promise<T>,
): Promise<T> {
  const hostId = ctx.machineConfig.get().id;
  const operationId = randomUUID();
  const lock: AcquireSourcePathLockInput = {
    orgId,
    hostId,
    operationId,
    kind: 'backup',
    now: new Date().toISOString(),
  };
  await ctx.locks.acquire(lock);
  const timer = setInterval(() => {
    void ctx.locks
      .renew(orgId, hostId, operationId, new Date().toISOString())
      .catch((error: unknown) => {
        ctx.logger.warn(
          { orgId, hostId, error: error instanceof Error ? error.message : String(error) },
          'backup lock renewal failed',
        );
      });
  }, SOURCE_PATH_LOCK_HEARTBEAT_MS);
  (timer as { unref?: () => void }).unref?.();
  try {
    return await work();
  } finally {
    clearInterval(timer);
    await ctx.locks.release(orgId, hostId, operationId).catch(() => undefined);
  }
}
