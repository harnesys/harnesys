import { describe, expect, test } from 'bun:test';
import type { WorkflowRunStatus } from '@harnesys/contracts';
import { workflowRunActivity } from './row-status';

function activityOf(status: WorkflowRunStatus) {
  return workflowRunActivity({ status });
}

describe('workflowRunActivity', () => {
  test('maps active run statuses to the shared sidebar activity language', () => {
    expect(activityOf('running')).toBe('running');
    expect(activityOf('waiting')).toBe('waiting');
    expect(activityOf('waiting_capacity')).toBe('waiting');
    expect(activityOf('paused')).toBe('paused');
    expect(activityOf('queued')).toBe('queued');
  });

  test('maps failures to error and terminal success/cancel to no activity', () => {
    expect(activityOf('failed')).toBe('error');
    expect(activityOf('timeout')).toBe('error');
    expect(activityOf('completed')).toBeNull();
    expect(activityOf('cancelled')).toBeNull();
  });
});
