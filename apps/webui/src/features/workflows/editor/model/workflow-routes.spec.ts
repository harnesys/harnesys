import { describe, expect, test } from 'bun:test';
import { studioPath } from '@/shared/config/routes';

describe('workflow routes', () => {
  test('builds org-scoped workflow and run paths', () => {
    expect(studioPath.workflows('org-1')).toBe('/o/org-1/workflows');
    expect(studioPath.workflow('org-1', 'wf-1')).toBe('/o/org-1/workflows/wf-1');
    expect(studioPath.workflowRun('org-1', 'wf-1', 'run-1')).toBe(
      '/o/org-1/workflows/wf-1/runs/run-1',
    );
  });

  test('encodes ids in workflow paths', () => {
    expect(studioPath.workflow('org 1', 'wf/1')).toBe('/o/org 1/workflows/wf%2F1');
    expect(studioPath.workflowRun('org-1', 'wf/1', 'run?1')).toBe(
      '/o/org-1/workflows/wf%2F1/runs/run%3F1',
    );
  });
});
