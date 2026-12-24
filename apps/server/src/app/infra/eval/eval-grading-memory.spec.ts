import { describe, expect, test } from 'bun:test';
import type { EvalCriterion, EvalEventFrame } from '@harnesys/contracts';
import {
  loadEvalRunMemorySnapshot,
  projectEvalMemorySnapshot,
} from '../../application/eval/eval-grading.helpers.ts';
import { StubEvalRepository } from '../../application/eval/eval-test.fixtures.ts';
import {
  CRITERIA,
  frame,
  makeGrading,
  RUN_ID,
  runOf,
  STAMP,
  TEST_BENCH_ID,
  TEST_ORG_ID,
  TRIAL_ID,
} from './eval-grading.spec-fixtures.ts';

describe('eval memory snapshot projection', () => {
  test('projects final snapshot facts and per-turn snapshots from run events only', () => {
    const events = [
      frame(1, {
        type: 'memory.snapshot',
        capturedAt: '2026-12-24T10:00:01.000Z',
        facts: [{ key: 'city', text: 'User lives in Paris', scope: 'long' }],
        afterTurn: 1,
      }),
      frame(2, {
        type: 'memory.snapshot',
        capturedAt: '2026-12-24T10:00:02.000Z',
        facts: [
          { key: 'city', text: 'User lives in Paris', scope: 'long' },
          { text: 'Prefers tea', scope: 'session' },
        ],
        afterTurn: 2,
      }),
      frame(3, {
        type: 'memory.snapshot',
        capturedAt: '2026-12-24T10:00:02.000Z',
        facts: [
          { key: 'city', text: 'User lives in Paris', scope: 'long' },
          { text: 'Prefers tea', scope: 'session' },
        ],
      }),
      frame(
        4,
        {
          type: 'memory.snapshot',
          capturedAt: '2026-12-24T10:00:09.000Z',
          facts: [{ key: 'other', text: 'Other run fact', scope: 'long' }],
        },
        '99999999-9999-4999-8999-999999999999',
      ),
    ];
    expect(projectEvalMemorySnapshot(events, RUN_ID)).toEqual({
      capturedAt: '2026-12-24T10:00:02.000Z',
      facts: [
        { key: 'city', text: 'User lives in Paris', scope: 'long' },
        { text: 'Prefers tea', scope: 'session' },
      ],
      turnSnapshots: [
        {
          afterTurn: 1,
          facts: [{ key: 'city', text: 'User lives in Paris', scope: 'long' }],
        },
        {
          afterTurn: 2,
          facts: [
            { key: 'city', text: 'User lives in Paris', scope: 'long' },
            { text: 'Prefers tea', scope: 'session' },
          ],
        },
      ],
    });
    expect(projectEvalMemorySnapshot([frame(1, { type: 'run.started' })], RUN_ID)).toBeNull();
    expect(
      projectEvalMemorySnapshot(
        [
          ...events,
          frame(5, {
            type: 'run.notice',
            code: 'memory_snapshot_failed',
            message: 'memory snapshot failed',
          }),
        ],
        RUN_ID,
      ),
    ).toBeNull();
  });

  test('loads snapshots from the graded run event stream and returns null for historical runs', async () => {
    const events = [
      frame(1, {
        type: 'memory.snapshot',
        capturedAt: STAMP,
        facts: [{ key: 'city', text: 'User lives in Paris', scope: 'long' }],
      }),
    ];
    class Repository extends StubEvalRepository {
      override async listEventsAfter(
        _orgId: string,
        _benchId: string,
        afterSeq: number,
        limit: number,
      ): Promise<EvalEventFrame[]> {
        return events.filter((item) => item.seq > afterSeq).slice(0, limit);
      }
    }
    expect(
      await loadEvalRunMemorySnapshot(new Repository(), TEST_ORG_ID, TEST_BENCH_ID, RUN_ID),
    ).toEqual({
      capturedAt: STAMP,
      facts: [{ key: 'city', text: 'User lives in Paris', scope: 'long' }],
    });
    expect(
      await loadEvalRunMemorySnapshot(
        new Repository(),
        TEST_ORG_ID,
        TEST_BENCH_ID,
        '99999999-9999-4999-8999-999999999999',
      ),
    ).toBeNull();
  });
});

describe('eval grading memory wiring', () => {
  test('forwards the snapshot loaded from run events into the checker context', async () => {
    const { service, checker, scores } = makeGrading({
      criteria: [CRITERIA[2] as EvalCriterion],
      run: runOf({ finalText: 'remembered' }),
      events: [
        frame(1, {
          type: 'memory.snapshot',
          capturedAt: STAMP,
          facts: [{ key: 'city', text: 'User lives in Paris', scope: 'long' }],
          afterTurn: 1,
        }),
        frame(2, {
          type: 'memory.snapshot',
          capturedAt: STAMP,
          facts: [{ key: 'city', text: 'User lives in Paris', scope: 'long' }],
        }),
      ],
    });
    const result = await service.gradeTrial({
      orgId: TEST_ORG_ID,
      benchId: TEST_BENCH_ID,
      trialId: TRIAL_ID,
    });
    expect(result.graded).toBe(true);
    expect(checker.contexts[0]?.memorySnapshot).toEqual({
      capturedAt: STAMP,
      facts: [{ key: 'city', text: 'User lives in Paris', scope: 'long' }],
      turnSnapshots: [
        {
          afterTurn: 1,
          facts: [{ key: 'city', text: 'User lives in Paris', scope: 'long' }],
        },
      ],
    });
    expect(scores.appended[0]).toMatchObject({ criterionKey: 'memory', passed: true });
  });

  test('historical runs without snapshots grade memory criteria as inconclusive', async () => {
    const { service, checker, scores } = makeGrading({
      criteria: [CRITERIA[2] as EvalCriterion],
      run: runOf({ finalText: 'remembered' }),
      events: [],
    });
    await service.gradeTrial({ orgId: TEST_ORG_ID, benchId: TEST_BENCH_ID, trialId: TRIAL_ID });
    expect(checker.contexts[0]?.memorySnapshot).toBeNull();
    expect(scores.appended[0]).toMatchObject({
      criterionKey: 'memory',
      passed: null,
      score: null,
      rationale: 'memory_snapshot_missing',
    });
  });
});
