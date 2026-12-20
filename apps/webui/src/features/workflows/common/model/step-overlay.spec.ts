import { describe, expect, test } from 'bun:test';
import {
  workflowForeachOverlay,
  workflowNodeOverlayFromStep,
  workflowStepDurationMs,
} from './step-overlay';

describe('workflow step overlays', () => {
  test('computes durations from ISO timestamps and now', () => {
    expect(workflowStepDurationMs(null, null)).toBeNull();
    expect(workflowStepDurationMs('not-a-date', null)).toBeNull();
    expect(workflowStepDurationMs('2026-01-01T00:00:00.000Z', '2026-01-01T00:00:02.500Z')).toBe(
      2500,
    );
    expect(
      workflowStepDurationMs('2026-01-01T00:00:00.000Z', null, '2026-01-01T00:00:05.000Z'),
    ).toBe(5000);
    expect(
      workflowStepDurationMs(
        '2026-01-01T00:00:00.000Z',
        null,
        Date.parse('2026-01-01T00:00:03.000Z'),
      ),
    ).toBe(3000);
    expect(workflowStepDurationMs('2026-01-01T00:00:05.000Z', '2026-01-01T00:00:01.000Z')).toBe(0);
  });

  test('maps a step to overlay fields with optional lock', () => {
    const overlay = workflowNodeOverlayFromStep(
      {
        status: 'failed',
        currentAttempt: 3,
        error: { code: 'agent_failed', message: 'boom' },
        startedAt: '2026-01-01T00:00:00.000Z',
        settledAt: '2026-01-01T00:00:04.000Z',
      },
      { locked: true, lockedReason: 'amendment' },
    );
    expect(overlay).toEqual({
      status: 'failed',
      attempt: 3,
      durationMs: 4000,
      errorMessage: 'boom',
      locked: true,
      lockedReason: 'amendment',
    });
    expect(workflowNodeOverlayFromStep({ status: 'queued' })).toEqual({
      status: 'queued',
      durationMs: null,
    });
  });

  test('builds foreach overlay from item statuses', () => {
    const overlay = workflowForeachOverlay(['ok', 'running', 'failed'], 4, 'running');
    expect(overlay.status).toBe('failed');
    expect(overlay.progress).toEqual({
      done: 2,
      total: 4,
      failed: 1,
      running: 1,
      status: 'failed',
    });
  });
});
