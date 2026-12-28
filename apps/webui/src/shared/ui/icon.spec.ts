import { describe, expect, test } from 'bun:test';
import { PuzzleIcon } from 'lucide-react';
import { isLucideIconName, LUCIDE_ICON_NAMES, lucideIcon } from './icon';

describe('lucideIcon lazy lookup', () => {
  test('returns a cached component reference for valid lucide icon names', () => {
    const sample = LUCIDE_ICON_NAMES.slice(0, 5);
    expect(sample.length).toBeGreaterThan(0);
    for (const name of sample) {
      expect(isLucideIconName(name)).toBe(true);
      const first = lucideIcon(name, PuzzleIcon);
      const second = lucideIcon(name, PuzzleIcon);
      expect(first).not.toBe(PuzzleIcon);
      expect(second).toBe(first);
    }
  });

  test('returns the fallback for unknown or prototype property names', () => {
    expect(isLucideIconName('not-a-real-lucide-icon')).toBe(false);
    expect(lucideIcon('not-a-real-lucide-icon', PuzzleIcon)).toBe(PuzzleIcon);
    expect(lucideIcon('toString', PuzzleIcon)).toBe(PuzzleIcon);
    expect(lucideIcon('constructor', PuzzleIcon)).toBe(PuzzleIcon);
    expect(lucideIcon('__proto__', PuzzleIcon)).toBe(PuzzleIcon);
  });
});
