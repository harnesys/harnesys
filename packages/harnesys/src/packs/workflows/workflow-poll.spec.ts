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

describe('workflow_status poll guard', () => {
  test('denies repeated unchanged active snapshots and allows progress or settlement', async () => {
    const port = new FakePort();
    const state = activeRun();
    port.getRun = async () => structuredClone(state) as never;
    const tool = toolOf(port, 'workflow_status');
    const guard = createPollGuard({ now: () => 1000 });

    const first = (await tool.execute({ runId: RUN_ID, include: ['run'] }, ctx)) as object;
    expect(first).toEqual({ run: state.run });
    expect(guard.check('workflow_status', pollObservationsOf(first) ?? []).allow).toBe(true);

    const repeat = (await tool.execute({ runId: RUN_ID }, ctx)) as object;
    const verdict = guard.check('workflow_status', pollObservationsOf(repeat) ?? []);
    expect(verdict.allow).toBe(false);
    if (!verdict.allow) {
      expect(verdict.message).toContain('poll_loop_denied');
      expect(verdict.message).toContain('Do not poll workflow_status');
    }

    state.steps[0] = {
      ...state.steps[0],
      status: 'ok',
      settledAt: '2026-01-01T00:00:02.000Z',
    } as never;
    const progressed = (await tool.execute({ runId: RUN_ID }, ctx)) as object;
    expect(guard.check('workflow_status', pollObservationsOf(progressed) ?? []).allow).toBe(true);

    state.run.status = 'completed';
    const settled = (await tool.execute({ runId: RUN_ID }, ctx)) as object;
    expect(pollObservationsOf(settled)).toBeUndefined();
  });

  test('workflow_status advertises snapshot-only semantics and poll_loop_denied', () => {
    const tool = toolOf(new FakePort(), 'workflow_status');
    expect(tool.description).toContain('NOT a wait API');
    expect(tool.description).toContain('poll_loop_denied');
    expect(tool.description).toContain('Do not loop on workflow_status');
  });

  test('workflow_events denies the same unchanged journal page and allows new events', async () => {
    const port = new FakePort();
    let latestSeq = 3;
    let events = [{ seq: 1 }, { seq: 3 }];
    port.listRunEvents = async () =>
      ({ runId: RUN_ID, events, latestSeq, nextFromSeq: null }) as never;
    const tool = toolOf(port, 'workflow_events');
    const guard = createPollGuard({ now: () => 1000 });

    const first = (await tool.execute({ runId: RUN_ID, fromSeq: 0 }, ctx)) as object;
    expect(guard.check('workflow_events', pollObservationsOf(first) ?? []).allow).toBe(true);

    const repeat = (await tool.execute({ runId: RUN_ID, fromSeq: 0 }, ctx)) as object;
    const verdict = guard.check('workflow_events', pollObservationsOf(repeat) ?? []);
    expect(verdict.allow).toBe(false);
    if (!verdict.allow) {
      expect(verdict.message).toContain('poll_loop_denied');
      expect(verdict.message).toContain('Do not poll workflow_events');
    }

    latestSeq = 4;
    events = [{ seq: 4 }];
    const fresh = (await tool.execute({ runId: RUN_ID, fromSeq: 0 }, ctx)) as object;
    expect(guard.check('workflow_events', pollObservationsOf(fresh) ?? []).allow).toBe(true);

    const nextPage = (await tool.execute({ runId: RUN_ID, fromSeq: 3 }, ctx)) as object;
    expect(guard.check('workflow_events', pollObservationsOf(nextPage) ?? []).allow).toBe(true);
  });
});
