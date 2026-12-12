import { describe, expect, test } from 'bun:test';
import { IssueValidationException } from './issue.error.ts';
import { normalizeIssueDate } from './issue.ts';

describe('normalizeIssueDate', () => {
  test('a date-only start becomes local midnight in the organization timezone', () => {
    expect(normalizeIssueDate('2026-03-03', 'start', 'Europe/Moscow')).toBe(
      '2026-03-02T21:00:00.000Z',
    );
  });

  test('a date-only due becomes local end-of-day in the organization timezone', () => {
    expect(normalizeIssueDate('2026-03-03', 'due', 'Europe/Moscow')).toBe(
      '2026-03-03T20:59:59.999Z',
    );
  });

  test('an ISO date-time keeps its instant', () => {
    expect(normalizeIssueDate('2026-03-03T14:30:00+03:00', 'start', 'Europe/Moscow')).toBe(
      '2026-03-03T11:30:00.000Z',
    );
  });

  test('an unparseable value is rejected', () => {
    expect(() => normalizeIssueDate('not-a-date', 'start', 'UTC')).toThrow(
      IssueValidationException,
    );
  });
});
