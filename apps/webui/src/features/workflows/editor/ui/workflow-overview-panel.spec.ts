import { describe, expect, test } from 'bun:test';
import { workflowOverviewStatus } from './workflow-overview-panel';

describe('workflowOverviewStatus', () => {
  test('explains archived, invalid, unsaved, unpublished and published states', () => {
    expect(
      workflowOverviewStatus({ archived: true, saveAction: 'saved', errors: 0, warnings: 0 }).label,
    ).toBe('Archived — read-only');
    expect(
      workflowOverviewStatus({ archived: false, saveAction: 'save', errors: 2, warnings: 1 }).label,
    ).toBe('2 validation errors');
    expect(
      workflowOverviewStatus({ archived: false, saveAction: 'save', errors: 0, warnings: 0 }).label,
    ).toBe('Unsaved changes');
    expect(
      workflowOverviewStatus({ archived: false, saveAction: 'publish', errors: 0, warnings: 0 })
        .label,
    ).toBe('Draft ready to publish');
    expect(
      workflowOverviewStatus({ archived: false, saveAction: 'saved', errors: 0, warnings: 1 })
        .label,
    ).toBe('Published and up to date');
  });
});
