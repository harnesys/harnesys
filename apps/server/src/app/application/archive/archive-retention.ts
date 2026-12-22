import { Cron } from 'croner';

export const ARCHIVE_RETENTION_DAY_MS = 24 * 60 * 60 * 1000;
export const ARCHIVE_RETENTION_WORKER_INTERVAL_MS = 60_000;

/** Returns the ISO cutoff timestamp: records archived strictly before this are stale. */
export function computeArchiveCutoff(now: Date, retentionDays: number): string {
  return new Date(now.getTime() - retentionDays * ARCHIVE_RETENTION_DAY_MS).toISOString();
}

export function isArchivedBefore(archivedAt: string | null | undefined, cutoff: string): boolean {
  if (archivedAt === null || archivedAt === undefined) {
    return false;
  }
  const archivedMs = Date.parse(archivedAt);
  const cutoffMs = Date.parse(cutoff);
  if (Number.isNaN(archivedMs) || Number.isNaN(cutoffMs)) {
    return archivedAt < cutoff;
  }
  return archivedMs < cutoffMs;
}

/**
 * Returns true when the cron schedule fires inside the half-open interval
 * `(now - windowMs, now]` in the given IANA timezone. A 60s window paired with
 * a 60s worker tick yields one run per matching minute (croner's `nextRun`
 * is strictly after its input, so exact minute boundaries do not double-fire).
 */
export function isArchiveCleanupDue(
  schedule: string,
  timeZone: string,
  now: Date,
  windowMs: number = ARCHIVE_RETENTION_WORKER_INTERVAL_MS,
): boolean {
  if (!Number.isFinite(now.getTime()) || !Number.isFinite(windowMs) || windowMs <= 0) {
    return false;
  }
  let job: Cron | null = null;
  try {
    job = new Cron(schedule, { timezone: timeZone, paused: true });
    const windowStart = new Date(now.getTime() - windowMs);
    const next = job.nextRun(windowStart);
    return next !== null && next.getTime() <= now.getTime();
  } catch {
    return false;
  } finally {
    job?.stop();
  }
}
