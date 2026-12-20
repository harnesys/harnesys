import { describe, expect, test } from 'bun:test';
import {
  foreachProgressView,
  formatWorkflowDuration,
  isTerminalWorkflowStepStatus,
  summarizeForeachStatuses,
  WORKFLOW_RUN_STATUS_VISUALS,
  WORKFLOW_STEP_STATUS_VISUALS,
  workflowRunStatusVisual,
  workflowStepStatusVisual,
} from './step-status';

describe('workflow status visuals', () => {
  test('covers every step and run status', () => {
    expect(Object.keys(WORKFLOW_STEP_STATUS_VISUALS).sort()).toEqual([
      'cancelled',
      'failed',
      'indeterminate',
      'ok',
      'queued',
      'running',
      'skipped',
      'waiting',
      'waiting_capacity',
    ]);
    expect(Object.keys(WORKFLOW_RUN_STATUS_VISUALS).sort()).toEqual([
      'cancelled',
      'completed',
      'failed',
      'paused',
      'queued',
      'running',
      'timeout',
      'waiting',
      'waiting_capacity',
    ]);
    expect(workflowStepStatusVisual('running')).toEqual({ label: 'Running', tone: 'live' });
    expect(workflowStepStatusVisual('indeterminate').tone).toBe('warn');
    expect(workflowRunStatusVisual('completed')).toEqual({ label: 'Completed', tone: 'ok' });
    expect(workflowRunStatusVisual('paused').tone).toBe('warn');
    expect(isTerminalWorkflowStepStatus('failed')).toBe(true);
    expect(isTerminalWorkflowStepStatus('running')).toBe(false);
  });
});

describe('foreach aggregation', () => {
  test('empty and queued collections', () => {
    expect(summarizeForeachStatuses([], 0)).toMatchObject({
      total: 0,
      done: 0,
      percent: 0,
      status: 'ok',
    });
    expect(summarizeForeachStatuses([], 0, 'ok').percent).toBe(100);
    const queued = summarizeForeachStatuses([undefined, undefined], 4);
    expect(queued.counts.queued).toBe(4);
    expect(queued.status).toBe('queued');
  });

  test('running, waiting, failed, indeterminate priorities', () => {
    expect(summarizeForeachStatuses(['ok', 'running'], 4, 'running').status).toBe('running');
    expect(summarizeForeachStatuses(['ok', 'waiting'], 4).status).toBe('waiting');
    expect(summarizeForeachStatuses(['ok', 'waiting_capacity'], 4).status).toBe('waiting');
    expect(summarizeForeachStatuses(['ok', 'failed'], 4).status).toBe('failed');
    expect(summarizeForeachStatuses(['failed', 'indeterminate'], 4).status).toBe('indeterminate');
    expect(summarizeForeachStatuses(['ok', 'ok'], 2, 'failed').status).toBe('failed');
  });

  test('completed aggregates and progress counts', () => {
    const allOk = summarizeForeachStatuses(['ok', 'skipped'], 2);
    expect(allOk).toMatchObject({ total: 2, done: 2, percent: 100, status: 'ok' });
    expect(allOk.counts).toMatchObject({ ok: 1, skipped: 1, queued: 0 });
    expect(summarizeForeachStatuses(['cancelled', 'cancelled'], 2).status).toBe('cancelled');
    expect(summarizeForeachStatuses(['skipped', 'skipped'], 2).status).toBe('skipped');
    const partial = summarizeForeachStatuses(['ok', 'failed', 'running'], 4);
    expect(partial).toMatchObject({ done: 2, percent: 50, status: 'failed' });
    expect(foreachProgressView(partial)).toEqual({
      done: 2,
      total: 4,
      failed: 1,
      running: 1,
      status: 'failed',
    });
    expect(summarizeForeachStatuses(['ok'], 4).status).toBe('running');
    expect(summarizeForeachStatuses(['ok'], 4, 'queued').status).toBe('queued');
  });
});

describe('duration formatting', () => {
  test('formats milliseconds through hours', () => {
    expect(formatWorkflowDuration(null)).toBe('—');
    expect(formatWorkflowDuration(Number.NaN)).toBe('—');
    expect(formatWorkflowDuration(450)).toBe('450ms');
    expect(formatWorkflowDuration(1200)).toBe('1.2s');
    expect(formatWorkflowDuration(12_400)).toBe('12s');
    expect(formatWorkflowDuration(65_000)).toBe('1m 5s');
    expect(formatWorkflowDuration(3_660_000)).toBe('1h 1m');
  });
});
