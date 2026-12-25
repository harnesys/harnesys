import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import { applyIncomingEvents } from '../apply-incoming';
import { feedDrop, feedUpdate } from './feed-engine';
import type { FeedDecision, ThreadFeed } from './feed-types';

const THREAD_ID = 'thread-background-report';
const REPORT_AT = '2026-12-03T01:00:00.000Z';

function backgroundReport(
  spawnId: string,
  runId: string,
  seq: number,
  threadSeq: number,
  clientEventId: string | undefined,
): SessionEvent {
  return {
    type: 'user',
    text: [
      `<event kind="background" source="python" code="${spawnId}" status="finished" at="${REPORT_AT}">`,
      '<body>result</body>',
      '<instructions>Use `agents_run` action `status` for the full output.</instructions>',
      '</event>',
    ].join('\n'),
    origin: 'background-agent',
    runId,
    seq,
    threadSeq,
    ...(clientEventId === undefined ? {} : { clientEventId }),
  } as SessionEvent;
}

function spawnIdsOf(feed: ThreadFeed): string[] {
  return feed.runs.flatMap((run) =>
    run.segments.flatMap((segment) => {
      if (segment.kind !== 'user') {
        return [];
      }
      const code = /code="([^"]+)"/.exec(segment.event.text ?? '')?.[1];
      return code === undefined ? [] : [code];
    }),
  );
}

function liveFeedOf(stream: SessionEvent[]): ThreadFeed {
  let log = { events: [] as SessionEvent[], seenAt: {}, seqCeil: {} as Record<string, number> };
  for (const event of stream) {
    const sink: FeedDecision[] = [];
    log = applyIncomingEvents(log, [event], Date.now(), sink);
    feedUpdate(THREAD_ID, log.events, log.seenAt, sink);
  }
  return feedUpdate(THREAD_ID, log.events, log.seenAt, null);
}

function readModelFeedOf(snapshot: SessionEvent[]): ThreadFeed {
  return feedUpdate(THREAD_ID, snapshot, {}, null);
}

function parentEvents(): SessionEvent[] {
  return [
    {
      type: 'user',
      text: 'spawn three children',
      runId: 'run-parent',
      seq: 1,
      threadSeq: 1,
      clientEventId: 'ce-parent',
    },
    { type: 'run.started', attempt: 1, runId: 'run-parent', seq: 2, threadSeq: 2 },
    ...['spawn-a', 'spawn-b', 'spawn-c'].map(
      (spawnId, index): SessionEvent => ({
        type: 'agent.spawned',
        agentId: 'python',
        spawnId,
        runId: 'run-parent',
        seq: 3 + index,
        threadSeq: 3 + index,
      }),
    ),
  ] as SessionEvent[];
}

function parentCompleted(): SessionEvent {
  return { type: 'run.completed', runId: 'run-parent', seq: 10, threadSeq: 10 };
}

describe('background report live merge', () => {
  test('one card per child when the report arrives through steering and a wake run', () => {
    feedDrop([THREAD_ID]);
    const reports = ['spawn-a', 'spawn-b', 'spawn-c'];
    const steered = reports.map((spawnId, index) =>
      backgroundReport(spawnId, 'run-parent', 6 + index, 6 + index, `bg-report:${spawnId}`),
    );
    const wakeRuns = reports.flatMap((spawnId, index): SessionEvent[] => {
      const runId = `run-wake-${spawnId}`;
      return [
        backgroundReport(spawnId, runId, 1, 20 + index * 3, `bg-report:${spawnId}`),
        { type: 'run.started', attempt: 1, runId, seq: 2, threadSeq: 21 + index * 3 },
        { type: 'run.completed', runId, seq: 3, threadSeq: 22 + index * 3 },
      ];
    });
    const stream = [...parentEvents(), ...steered, parentCompleted(), ...wakeRuns];
    const live = liveFeedOf(stream);

    expect(spawnIdsOf(live).sort()).toEqual(['spawn-a', 'spawn-b', 'spawn-c']);
  });

  test('a replayed frame and a read-model rebuild keep one card per child', () => {
    feedDrop([THREAD_ID]);
    const reports = ['spawn-a', 'spawn-b', 'spawn-c'];
    const persisted = reports.flatMap((spawnId, index): SessionEvent[] => {
      const runId = `run-wake-${spawnId}`;
      return [
        backgroundReport(spawnId, runId, 1, 20 + index * 3, `bg-report:${spawnId}`),
        { type: 'run.started', attempt: 1, runId, seq: 2, threadSeq: 21 + index * 3 },
        { type: 'run.completed', runId, seq: 3, threadSeq: 22 + index * 3 },
      ];
    });
    const snapshot = [...parentEvents(), parentCompleted(), ...persisted];
    const replay = persisted[0];
    expect(replay).toBeDefined();
    const live = liveFeedOf(replay === undefined ? snapshot : [...snapshot, replay, replay]);

    expect(spawnIdsOf(live).sort()).toEqual(['spawn-a', 'spawn-b', 'spawn-c']);

    feedDrop([THREAD_ID]);
    const reloaded = readModelFeedOf(snapshot);

    expect(spawnIdsOf(reloaded).sort()).toEqual(['spawn-a', 'spawn-b', 'spawn-c']);
  });
});
