import { describe, expect, test } from 'bun:test';
import { formatFactIndexLine, relevanceScore } from './relevance.ts';

const NOW = Date.parse('2026-10-24T12:00:00.000Z');

describe('relevanceScore', () => {
  test('fresher fact outranks an older one at equal importance', () => {
    const fresh = relevanceScore(
      { importance: 5, updatedAt: '2026-10-24T00:00:00.000Z', accessCount: 1 },
      NOW,
      30,
    );
    const older = relevanceScore(
      { importance: 5, updatedAt: '2026-09-24T00:00:00.000Z', accessCount: 1 },
      NOW,
      30,
    );
    expect(fresh).toBeGreaterThan(older);
  });

  test('higher accessCount outranks lower at equal age and importance', () => {
    const often = relevanceScore(
      { importance: 5, updatedAt: '2026-10-24T00:00:00.000Z', accessCount: 10 },
      NOW,
      30,
    );
    const once = relevanceScore(
      { importance: 5, updatedAt: '2026-10-24T00:00:00.000Z', accessCount: 1 },
      NOW,
      30,
    );
    expect(often).toBeGreaterThan(once);
  });
});

describe('formatFactIndexLine', () => {
  test('renders key, first line, age and access count', () => {
    const line = formatFactIndexLine(
      {
        id: 'fact-123456789',
        key: 'prod-url',
        text: 'Production URL\nsecond line',
        updatedAt: '2026-12-09T10:00:00.000Z',
        accessCount: 3,
      },
      200,
    );
    expect(line).toBe('- prod-url: Production URL [updated 09.12, accesses 3]');
  });

  test('clips long text and falls back to a short id without a key', () => {
    const line = formatFactIndexLine(
      { id: 'abcdef123456', text: 'x'.repeat(250), updatedAt: '2026-12-09T10:00:00.000Z' },
      200,
    );
    expect(line).toBe(`- #abcdef123456: ${'x'.repeat(200)}… [updated 09.12, accesses 0]`);
  });
});
