import { describe, expect, test } from 'bun:test';
import { issueDueDateAnchor } from './escalation-due.ts';

describe('issue due date anchor', () => {
  test('a date-only value means the end of that calendar day in the organization timezone', () => {
    expect(issueDueDateAnchor('2026-12-03', 'Europe/Moscow')).toBe('2026-12-03T20:59:59.999Z');
  });

  test('a full ISO timestamp is used as the instant it describes', () => {
    expect(issueDueDateAnchor('2026-12-03T10:15:00.000Z', 'UTC')).toBe('2026-12-03T10:15:00.000Z');
    expect(issueDueDateAnchor('2026-12-03T12:15:00+02:00', 'UTC')).toBe('2026-12-03T10:15:00.000Z');
  });

  test('invalid values resolve to null', () => {
    expect(issueDueDateAnchor('2026-02-31', 'UTC')).toBeNull();
    expect(issueDueDateAnchor('not-a-date', 'UTC')).toBeNull();
  });
});
