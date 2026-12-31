import { describe, expect, test } from 'bun:test';
import { workflowSaveActionOf } from './workflow-detail-helpers';

function state(draftHash: string | null, activeHash: string | null) {
  return {
    draft: draftHash === null ? null : { contentHash: draftHash },
    activeVersion: activeHash === null ? null : { contentHash: activeHash },
  };
}

describe('workflowSaveActionOf', () => {
  test('shows save while the graph has unsaved edits', () => {
    expect(workflowSaveActionOf(true, state('draft', 'active'), undefined)).toBe('save');
  });

  test('shows publish for an unpublished saved draft', () => {
    expect(workflowSaveActionOf(false, state('draft', null), undefined)).toBe('publish');
    expect(workflowSaveActionOf(false, state('draft', 'active'), undefined)).toBe('publish');
  });

  test('shows a disabled save when the saved content is already published', () => {
    expect(workflowSaveActionOf(false, state('same', 'same'), undefined)).toBe('saved');
    expect(workflowSaveActionOf(false, state(null, 'active'), undefined)).toBe('saved');
  });

  test('uses separately loaded draft versions', () => {
    expect(workflowSaveActionOf(false, state(null, null), { contentHash: 'draft' })).toBe(
      'publish',
    );
  });
});
