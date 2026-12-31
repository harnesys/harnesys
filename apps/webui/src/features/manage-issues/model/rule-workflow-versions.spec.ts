import { describe, expect, test } from 'bun:test';
import { ACTIVE_WORKFLOW_VERSION, workflowVersionSelection } from './rule-workflow-versions';

const VERSIONS = [
  { versionNumber: 1, status: 'published' as const },
  { versionNumber: 2, status: 'published' as const },
  { versionNumber: 3, status: 'draft' as const },
];

describe('rule workflow version selection', () => {
  test('offers active and published versions only', () => {
    const selection = workflowVersionSelection(VERSIONS, undefined, 'ready');
    expect(selection.missing).toBe(false);
    expect(selection.options).toEqual([
      { value: ACTIVE_WORKFLOW_VERSION, label: 'Active version' },
      { value: '1', label: 'v1' },
      { value: '2', label: 'v2' },
    ]);
  });

  test('marks an unpublished or missing pinned version', () => {
    const draft = workflowVersionSelection(VERSIONS, 3, 'ready');
    expect(draft.missing).toBe(true);
    expect(draft.options.at(-1)).toEqual({ value: '3', label: 'v3 (not published)' });
    const missing = workflowVersionSelection(VERSIONS, 9, 'ready');
    expect(missing.missing).toBe(true);
    expect(missing.options.at(-1)).toEqual({ value: '9', label: 'v9 (not published)' });
  });

  test('does not warn before versions load or after a load error', () => {
    expect(workflowVersionSelection([], 3, 'pending').missing).toBe(false);
    expect(workflowVersionSelection([], 3, 'pending').options.at(-1)).toEqual({
      value: '3',
      label: 'v3',
    });
    expect(workflowVersionSelection([], 3, 'error').missing).toBe(false);
    expect(workflowVersionSelection([], 3, 'error').options.at(-1)).toEqual({
      value: '3',
      label: 'v3 (unavailable)',
    });
  });

  test('keeps a published pinned version without a duplicate option', () => {
    const selection = workflowVersionSelection(VERSIONS, 2, 'ready');
    expect(selection.missing).toBe(false);
    expect(selection.options).toEqual([
      { value: ACTIVE_WORKFLOW_VERSION, label: 'Active version' },
      { value: '1', label: 'v1' },
      { value: '2', label: 'v2' },
    ]);
  });
});
