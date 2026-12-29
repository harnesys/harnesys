export { SCREEN_LOCK_STORAGE_KEY } from '@/shared/api/screen-lock-flag';
export const SCREEN_ACTIVITY_STORAGE_KEY = 'harnesys.screenActivity';

export function screenLockDue(
  lastActivityMs: number,
  nowMs: number,
  timeoutSec: number | null,
): boolean {
  if (timeoutSec == null || timeoutSec <= 0) {
    return false;
  }
  return nowMs - lastActivityMs >= timeoutSec * 1000;
}
