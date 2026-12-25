import { describe, expect, test } from 'bun:test';
import type {
  PublishFeedEntryRequest,
  PublishFeedEntryUseCase,
} from '../../application/feeds/publish-feed-entry.use-case.ts';
import type { EvalBenchAggregate } from '../../domain/eval/eval-bench.ts';
import { buildEvalBenchChange } from '../../domain/eval/eval-bench-change.ts';
import type { EvalEventFrame, EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import type { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { emptyEvalRunStats } from '../../domain/eval/eval-stats.ts';
import { EvalFeedEventsPublisher } from './feed-events.eval.ts';

const ORG_ID = 'org-1';
const BENCH_ID = '11111111-1111-4111-8111-111111111111';
const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222';
const RUN_ID = '33333333-3333-4333-8333-333333333333';
const AGENT_ID = '44444444-4444-4444-8444-444444444444';

function aggregate(): EvalBenchAggregate {
  return {
    bench: {
      id: BENCH_ID,
      orgId: ORG_ID,
      title: 'Prompt regression bench',
      prompt: 'Fix the failing test',
      status: 'running',
      nextEventSeq: 1,
      verdict: {
        outcome: 'winner',
        winnerParticipantId: PARTICIPANT_ID,
        notes: 'Variant B is faster',
        updatedAt: '2026-12-19T00:05:00.000Z',
      },
      repeatCount: 1,
      suite: null,
      options: {},
      budget: {},
      origin: {
        kind: 'user',
        agentId: null,
        threadId: 'thread-1',
        runId: null,
      },
      iterationOfBenchId: null,
      startedAt: null,
      deadlineAt: null,
      costCapUnverified: false,
      createdByUserId: 'user-1',
      createdAt: '2026-12-19T00:00:00.000Z',
      updatedAt: '2026-12-19T00:00:00.000Z',
      completedAt: null,
      archivedAt: null,
    },
    participants: [
      {
        id: PARTICIPANT_ID,
        orgId: ORG_ID,
        benchId: BENCH_ID,
        position: 0,
        target: { kind: 'agent', agentId: AGENT_ID },
        label: 'Agent A',
        createdAt: '2026-12-19T00:00:00.000Z',
      },
    ],
    runs: [],
    lastEventSeq: 1,
  };
}

function frame(event: EvalStreamEvent): EvalEventFrame {
  return {
    seq: 3,
    benchId: BENCH_ID,
    participantId: PARTICIPANT_ID,
    runId: RUN_ID,
    at: '2026-12-19T00:03:00.000Z',
    event,
    runStats: { ...emptyEvalRunStats(), steps: 4, toolCalls: 2, costUsd: 0.125 },
  };
}

function recordingPublisher(): {
  requests: PublishFeedEntryRequest[];
  publisher: PublishFeedEntryUseCase;
} {
  const requests: PublishFeedEntryRequest[] = [];
  const publisher: PublishFeedEntryUseCase = {
    execute: async (request: PublishFeedEntryRequest) => {
      requests.push(request);
      return { entryId: 'entry-1', created: true, deliveredFeedIds: [] };
    },
  } as never;
  return { requests, publisher };
}

function repository(): EvalRepositoryPort {
  return {
    getBenchAggregate: async () => aggregate(),
  } as never;
}

describe('EvalFeedEventsPublisher', () => {
  test('publishes only terminal eval frames with outcome, stats and bench context', async () => {
    const { requests, publisher } = recordingPublisher();
    const feedPublisher = new EvalFeedEventsPublisher(publisher, repository());
    await feedPublisher.handleFrame(ORG_ID, BENCH_ID, frame({ type: 'run.started' }));
    expect(requests).toEqual([]);

    await feedPublisher.handleFrame(
      ORG_ID,
      BENCH_ID,
      frame({ type: 'run.completed', finalText: 'All tests pass' }),
    );
    await feedPublisher.handleFrame(
      ORG_ID,
      BENCH_ID,
      frame({ type: 'run.failed', code: 'agent_error', message: 'boom' }),
    );

    expect(requests).toHaveLength(2);
    expect(requests[0]).toMatchObject({
      eventType: 'eval.run_settled',
      severity: 'success',
      title: 'Eval run completed: Prompt regression bench',
      body: 'All tests pass',
      tags: ['completed', 'run.completed'],
      facets: { agentId: AGENT_ID, actorId: null },
      refs: { threadId: 'thread-1' },
      occurredAt: '2026-12-19T00:03:00.000Z',
      dedupeKey: `eval-run-settled:${BENCH_ID}:${RUN_ID}`,
    });
    expect(requests[0]?.blocks?.[0]).toMatchObject({
      type: 'fields',
      fields: expect.arrayContaining([
        { label: 'Participant', value: 'Agent A' },
        { label: 'Steps', value: '4' },
        { label: 'Cost', value: '$0.1250' },
      ]),
    });
    expect(requests[1]).toMatchObject({
      severity: 'error',
      body: 'agent_error: boom',
      title: 'Eval run failed: Prompt regression bench',
    });
  });

  test('publishes verdict updates and bench deletions from eval changes', async () => {
    const { requests, publisher } = recordingPublisher();
    const feedPublisher = new EvalFeedEventsPublisher(publisher, repository());
    await feedPublisher.handleChange(
      ORG_ID,
      BENCH_ID,
      buildEvalBenchChange(BENCH_ID, 'run.updated', { runId: RUN_ID }),
    );
    expect(requests).toEqual([]);

    const verdictChange = {
      ...buildEvalBenchChange(BENCH_ID, 'verdict.updated'),
      at: '2026-12-19T00:05:00.000Z',
    };
    await feedPublisher.handleChange(ORG_ID, BENCH_ID, verdictChange);
    await feedPublisher.handleChange(
      ORG_ID,
      BENCH_ID,
      buildEvalBenchChange(BENCH_ID, 'bench.deleted'),
    );

    expect(requests).toHaveLength(2);
    expect(requests[0]).toMatchObject({
      eventType: 'eval.verdict_updated',
      severity: 'success',
      title: 'Eval verdict winner: Prompt regression bench',
      body: 'Variant B is faster',
      tags: ['verdict', 'winner'],
      facets: { agentId: AGENT_ID, actorId: null },
      refs: { threadId: 'thread-1' },
      occurredAt: '2026-12-19T00:05:00.000Z',
      dedupeKey: `eval-verdict:${BENCH_ID}:2026-12-19T00:05:00.000Z:winner`,
    });
    expect(requests[1]).toMatchObject({
      eventType: 'eval.bench_deleted',
      severity: 'warning',
      title: 'Eval bench deleted',
      tags: ['deleted'],
      dedupeKey: `eval-bench-deleted:${BENCH_ID}`,
    });
  });
});
