import { describe, expect, test } from 'bun:test';
import { formatSkillsCatalog } from './skills-catalog.ts';

describe('formatSkillsCatalog', () => {
  test('hides skills that opt out of model invocation', () => {
    const catalog = formatSkillsCatalog([
      { name: 'auto', description: 'always listed' },
      { name: 'manual', description: 'user only', disableModelInvocation: true },
    ]);
    expect(catalog.text).toContain('- auto: always listed');
    expect(catalog.text).not.toContain('manual');
    expect(catalog.entries.map((entry) => entry.name)).toEqual(['auto']);
  });

  test('returns an empty catalog when every skill is user-only', () => {
    const catalog = formatSkillsCatalog([
      { name: 'manual', description: 'user only', disableModelInvocation: true },
    ]);
    expect(catalog.text).toBe('');
    expect(catalog.entries).toEqual([]);
  });
});
