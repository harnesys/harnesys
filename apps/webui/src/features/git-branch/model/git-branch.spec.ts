import { describe, expect, test } from 'bun:test';
import { checkoutCreateFrom } from './git-branch';

describe('checkoutCreateFrom', () => {
  test('uses the explicit branch or commit when provided', () => {
    expect(checkoutCreateFrom('develop', 'main')).toBe('develop');
  });

  test('starts from the current branch when no source is given', () => {
    expect(checkoutCreateFrom(undefined, 'main')).toBe('main');
  });

  test('falls back to HEAD on a detached checkout', () => {
    expect(checkoutCreateFrom(undefined, null)).toBe('HEAD');
  });
});
