import { describe, expect, test } from 'bun:test';
import { migrateAllSectionState, useAllSection } from './all-section.store';
import { ALL_THREAD_KINDS, DEFAULT_HIDDEN_KINDS } from './all-threads-view';

describe('all-section workflow defaults', () => {
  test('workflows section is hidden by default and reset restores it', () => {
    expect(useAllSection.getState().hiddenKinds).toEqual([...DEFAULT_HIDDEN_KINDS]);
    expect(ALL_THREAD_KINDS.at(-1)).toBe('workflows');
    useAllSection.getState().toggleKindHidden('workflows');
    expect(useAllSection.getState().hiddenKinds).not.toContain('workflows');
    useAllSection.getState().resetSections();
    expect(useAllSection.getState().hiddenKinds).toContain('workflows');
    expect(useAllSection.getState().kindOrder).toEqual([...ALL_THREAD_KINDS]);
  });

  test('migration hides workflows for legacy persisted state', () => {
    const migrated = migrateAllSectionState({
      unitScopes: ['org'],
      views: ['all'],
      kindOrder: ['agents', 'evals', 'groups', 'issues', 'people', 'runs'],
      hiddenKinds: [],
      flatSort: 'time',
    });
    expect(migrated.kindOrder).toEqual([...ALL_THREAD_KINDS]);
    expect(migrated.hiddenKinds).toContain('workflows');
  });

  test('migration keeps an explicit workflow choice when already present', () => {
    const migrated = migrateAllSectionState({
      hiddenKinds: ['agents', 'workflows'],
      flatSort: 'time',
    });
    expect(migrated.hiddenKinds).toEqual(['agents', 'workflows']);
  });
});
