import { describe, expect, test } from 'bun:test';
import { screenLockDue } from './screen-lock-timing';

describe('screenLockDue', () => {
  test('stays open until the idle timeout and ignores a disabled lock', () => {
    expect(screenLockDue(1_000, 60_999, 60)).toBe(false);
    expect(screenLockDue(1_000, 61_000, 60)).toBe(true);
    expect(screenLockDue(1_000, 120_000, null)).toBe(false);
    expect(screenLockDue(1_000, 120_000, 0)).toBe(false);
  });
});
