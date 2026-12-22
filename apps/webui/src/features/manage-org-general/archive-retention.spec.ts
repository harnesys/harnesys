import { describe, expect, test } from 'bun:test';
import {
  archiveRetentionOf,
  parseRetentionDays,
  retentionDaysError,
  sameExcludedKinds,
  scheduleError,
  toggleExcludedKind,
} from './archive-retention';

describe('parseRetentionDays', () => {
  test('accepts whole numbers within range', () => {
    expect(parseRetentionDays('1')).toBe(1);
    expect(parseRetentionDays('30')).toBe(30);
    expect(parseRetentionDays(' 3650 ')).toBe(3650);
  });

  test('rejects blank, fractional and out-of-range values', () => {
    expect(parseRetentionDays('')).toBeNull();
    expect(parseRetentionDays('0')).toBeNull();
    expect(parseRetentionDays('3651')).toBeNull();
    expect(parseRetentionDays('1.5')).toBeNull();
    expect(parseRetentionDays('-3')).toBeNull();
    expect(retentionDaysError('0')).not.toBeNull();
    expect(retentionDaysError('30')).toBeNull();
  });
});

describe('scheduleError', () => {
  test('accepts five non-empty cron fields', () => {
    expect(scheduleError('0 3 * * *')).toBeNull();
    expect(scheduleError('  */15  4  1  1  * ')).toBeNull();
  });

  test('rejects blank and wrong field counts', () => {
    expect(scheduleError('')).not.toBeNull();
    expect(scheduleError('0 3 * *')).not.toBeNull();
    expect(scheduleError('0 3 * * * *')).not.toBeNull();
    expect(scheduleError('   ')).not.toBeNull();
  });
});

describe('toggleExcludedKind', () => {
  test('adds and removes kinds in canonical order', () => {
    expect(toggleExcludedKind([], 'issues', true)).toEqual(['issues']);
    expect(toggleExcludedKind(['issues'], 'inbox', true)).toEqual(['inbox', 'issues']);
    expect(toggleExcludedKind(['inbox', 'issues'], 'inbox', false)).toEqual(['issues']);
    expect(toggleExcludedKind(['issues'], 'issues', true)).toEqual(['issues']);
  });

  test('compares kinds regardless of order and deduplicates', () => {
    expect(sameExcludedKinds(['issues', 'inbox'], ['inbox', 'issues', 'inbox'])).toBe(true);
    expect(sameExcludedKinds(['issues'], ['inbox'])).toBe(false);
    expect(sameExcludedKinds([], [])).toBe(true);
  });
});

describe('archiveRetentionOf', () => {
  test('falls back to contract defaults when settings are missing', () => {
    expect(archiveRetentionOf(undefined)).toEqual({
      enabled: false,
      retentionDays: 30,
      schedule: '0 3 * * *',
      excludedKinds: [],
    });
  });
});
