import { describe, expect, test } from 'bun:test';
import { createPollGuard, pollObservationsOf } from '../../domain/poll-guard.ts';
import { ctx, FakePort, RUN_ID, toolOf } from './tools-test-fixtures.ts';

function activeRun() {
  return {
    run: {
      id: RUN_ID,
      status: 'running',
      waitingReason: null,
      stopReason: null,
      verdict: null,
      usage: { steps: 1, tokens: 10, agentCalls: 1 },
    },
    steps: [
      {
        pathKey: 'root/agent:work',
        status: 'running',
        currentAttempt: 1,
        settledAt: null,
      },
    ],
    humanTasks: [],
    amendments: [],
    artifacts: [],
  };
}

describe('workflow_run_admin poll guard', () => {
  test('denies repeated unchanged active snapshots and allows progress or settlement', async () => {
    const port = new FakePort();
    const state = activeRun();
    port.getRun = async () => structuredClone(state) as never;
    const tool = toolOf(port, 'workflow_run_admin');
    const guard = createPollGuard({ now: () => 1000 });

    const first = (await tool.execute(
      { action: 'status', runId: RUN_ID, include: ['run'] },
      ctx,
    )) as object;
    expect(first).toEqual({ run: state.run });
    expect(guard.check('workflow_run_admin', pollObservationsOf(first) ?? []).allow).toBe(true);

    const repeat = (await tool.execute({ action: 'status', runId: RUN_ID }, ctx)) as object;
    const verdict = guard.check('workflow_run_admin', pollObservationsOf(repeat) ?? []);
    expect(verdict.allow).toBe(false);
    if (!verdict.allow) {
      expect(verdict.message).toContain('poll_loop_denied');
      expect(verdict.message).toContain('Do not poll workflow_run_admin action "status"');
    }

    state.steps[0] = {
      ...state.steps[0],
      status: 'ok',
      settledAt: '2026-01-01T00:00:02.000Z',
    } as never;
    const progressed = (await tool.execute({ action: 'status', runId: RUN_ID }, ctx)) as object;
    expect(guard.check('workflow_run_admin', pollObservationsOf(progressed) ?? []).allow).toBe(
      true,
    );

    state.run.status = 'completed';
    const settled = (await tool.execute({ action: 'status', runId: RUN_ID }, ctx)) as object;
    expect(pollObservationsOf(settled)).toBeUndefined();
  });

  test('workflow_run_admin advertises snapshot-only semantics and poll_loop_denied', () => {
    const tool = toolOf(new FakePort(), 'workflow_run_admin');
    expect(tool.description).toContain('NOT a wait API');
    expect(tool.description).toContain('poll_loop_denied');
    expect(tool.description).toContain('do not loop on it');
  });

  test('workflow_run_admin events denies the same unchanged journal page and allows new events', async () => {
    const port = new FakePort();
    let latestSeq = 3;
    let events = [{ seq: 1 }, { seq: 3 }];
    port.listRunEvents = async () =>
      ({ runId: RUN_ID, events, latestSeq, nextFromSeq: null }) as never;
    const tool = toolOf(port, 'workflow_run_admin');
    const guard = createPollGuard({ now: () => 1000 });

    const first = (await tool.execute(
      { action: 'events', runId: RUN_ID, fromSeq: 0 },
      ctx,
    )) as object;
    expect(guard.check('workflow_run_admin', pollObservationsOf(first) ?? []).allow).toBe(true);

    const repeat = (await tool.execute(
      { action: 'events', runId: RUN_ID, fromSeq: 0 },
      ctx,
    )) as object;
    const verdict = guard.check('workflow_run_admin', pollObservationsOf(repeat) ?? []);
    expect(verdict.allow).toBe(false);
    if (!verdict.allow) {
      expect(verdict.message).toContain('poll_loop_denied');
      expect(verdict.message).toContain('Do not poll workflow_run_admin action "events"');
    }

    latestSeq = 4;
    events = [{ seq: 4 }];
    const fresh = (await tool.execute(
      { action: 'events', runId: RUN_ID, fromSeq: 0 },
      ctx,
    )) as object;
    expect(guard.check('workflow_run_admin', pollObservationsOf(fresh) ?? []).allow).toBe(true);

    const nextPage = (await tool.execute(
      { action: 'events', runId: RUN_ID, fromSeq: 3 },
      ctx,
    )) as object;
    expect(guard.check('workflow_run_admin', pollObservationsOf(nextPage) ?? []).allow).toBe(true);
  });
});
