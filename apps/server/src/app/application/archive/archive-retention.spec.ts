import { describe, expect, test } from 'bun:test';
import {
  ARCHIVE_RETENTION_DAY_MS,
  computeArchiveCutoff,
  isArchiveCleanupDue,
  isArchivedBefore,
} from './archive-retention.ts';

describe('archive retention pure helpers', () => {
  test('computes the cutoff from now and retention days', () => {
    const now = new Date('2026-06-15T12:00:00.000Z');
    expect(computeArchiveCutoff(now, 30)).toBe(
      new Date(now.getTime() - 30 * ARCHIVE_RETENTION_DAY_MS).toISOString(),
    );
    expect(computeArchiveCutoff(now, 1)).toBe('2026-06-14T12:00:00.000Z');
    expect(computeArchiveCutoff(now, 3650)).toBe(
      new Date(now.getTime() - 3650 * ARCHIVE_RETENTION_DAY_MS).toISOString(),
    );
  });

  test('compares archived timestamps strictly before the cutoff', () => {
    const cutoff = '2026-01-01T00:00:00.000Z';
    expect(isArchivedBefore('2025-12-31T23:59:59.999Z', cutoff)).toBe(true);
    expect(isArchivedBefore('2026-01-01T00:00:00.000Z', cutoff)).toBe(false);
    expect(isArchivedBefore('2026-01-01T00:00:00.001Z', cutoff)).toBe(false);
    expect(isArchivedBefore(null, cutoff)).toBe(false);
    expect(isArchivedBefore(undefined, cutoff)).toBe(false);
  });

  test('daily schedule is due only in its matching window', () => {
    const schedule = '0 3 * * *';
    expect(isArchiveCleanupDue(schedule, 'UTC', new Date('2026-03-10T02:59:59.000Z'))).toBe(false);
    expect(isArchiveCleanupDue(schedule, 'UTC', new Date('2026-03-10T03:00:00.000Z'))).toBe(true);
    expect(isArchiveCleanupDue(schedule, 'UTC', new Date('2026-03-10T03:00:59.999Z'))).toBe(true);
    // Exactly one run at the next minute boundary: the previous minute's due
    // window is half-open, so the same cron fire is not reported twice.
    expect(isArchiveCleanupDue(schedule, 'UTC', new Date('2026-03-10T03:01:00.000Z'))).toBe(false);
    expect(isArchiveCleanupDue(schedule, 'UTC', new Date('2026-03-10T03:01:30.000Z'))).toBe(false);
    expect(isArchiveCleanupDue(schedule, 'UTC', new Date('2026-03-11T03:00:10.000Z'))).toBe(true);
  });

  test('every-minute schedule is due on each tick minute', () => {
    const schedule = '* * * * *';
    expect(isArchiveCleanupDue(schedule, 'UTC', new Date('2026-03-10T03:00:00.000Z'))).toBe(true);
    expect(isArchiveCleanupDue(schedule, 'UTC', new Date('2026-03-10T03:00:30.000Z'))).toBe(true);
    expect(isArchiveCleanupDue(schedule, 'UTC', new Date('2026-03-10T03:01:00.000Z'))).toBe(true);
  });

  test('evaluates the schedule in the org timezone', () => {
    const schedule = '0 3 * * *';
    // 2026-01-15 03:00 in America/New_York (EST, UTC-5) is 08:00 UTC.
    expect(
      isArchiveCleanupDue(schedule, 'America/New_York', new Date('2026-01-15T08:00:00Z')),
    ).toBe(true);
    expect(
      isArchiveCleanupDue(schedule, 'America/New_York', new Date('2026-01-15T07:00:00Z')),
    ).toBe(false);
  });

  test('respects an explicit window and rejects invalid input', () => {
    const schedule = '0 3 * * *';
    expect(isArchiveCleanupDue(schedule, 'UTC', new Date('2026-03-10T03:00:45.000Z'), 30_000)).toBe(
      false,
    );
    expect(isArchiveCleanupDue(schedule, 'UTC', new Date('2026-03-10T03:00:45.000Z'), 60_000)).toBe(
      true,
    );
    expect(isArchiveCleanupDue('bad', 'UTC', new Date('2026-03-10T03:00:00.000Z'))).toBe(false);
    expect(
      isArchiveCleanupDue('0 3 * * *', 'Not/AZone', new Date('2026-03-10T03:00:00.000Z')),
    ).toBe(false);
  });
});
