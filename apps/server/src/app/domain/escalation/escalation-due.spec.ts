import { describe, expect, test } from 'bun:test';
import { issueDueDateAnchor } from './escalation-due.ts';

describe('issue due date anchor', () => {
  test('a date-only value means the end of that calendar day in the server timezone', () => {
    const anchor = issueDueDateAnchor('2026-12-03');
    expect(anchor).not.toBeNull();
    const date = new Date(anchor ?? '');
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(11);
    expect(date.getDate()).toBe(3);
    expect(date.getHours()).toBe(23);
    expect(date.getMinutes()).toBe(59);
    expect(date.getSeconds()).toBe(59);
    expect(date.getMilliseconds()).toBe(999);
  });

  test('a full ISO timestamp is used as the instant it describes', () => {
    expect(issueDueDateAnchor('2026-12-03T10:15:00.000Z')).toBe('2026-12-03T10:15:00.000Z');
    expect(issueDueDateAnchor('2026-12-03T12:15:00+02:00')).toBe('2026-12-03T10:15:00.000Z');
  });

  test('invalid values resolve to null', () => {
    expect(issueDueDateAnchor('2026-02-31')).toBeNull();
    expect(issueDueDateAnchor('not-a-date')).toBeNull();
  });
});
