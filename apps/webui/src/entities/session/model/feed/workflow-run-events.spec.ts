import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import { applyIncomingEvents } from '../apply-incoming';
import { feedDrop, feedUpdate } from './feed-engine';
import type { FeedDecision, ThreadFeed } from './feed-types';

const THREAD_ID = 'thread-workflow-run-events';
const RUN_ID = 'run-1';

function workflowEvent(
  phase: 'started' | 'settled',
  threadSeq: number,
  clientEventId = `workflow-run-${phase}:${RUN_ID}`,
): SessionEvent {
  return {
    type: 'user',
    text: `<event kind="workflow" source="wf-1" code="${RUN_ID}" status="completed" badge="wf">\n</event>`,
    origin: 'workflow',
    threadSeq,
    clientEventId,
  } as SessionEvent;
}

function cardEventsOf(feed: ThreadFeed): Array<SessionEvent & { type: 'user' }> {
  return feed.runs.flatMap((run) =>
    run.segments.flatMap((segment) =>
      segment.kind === 'user' && segment.event.origin === 'workflow' ? [segment.event] : [],
    ),
  );
}

function liveFeedOf(stream: SessionEvent[]): ThreadFeed {
  feedDrop([THREAD_ID]);
  let log = { events: [] as SessionEvent[], seenAt: {}, seqCeil: {} as Record<string, number> };
  for (const event of stream) {
    const sink: FeedDecision[] = [];
    log = applyIncomingEvents(log, [event], Date.now(), sink);
    feedUpdate(THREAD_ID, log.events, log.seenAt, sink);
  }
  return feedUpdate(THREAD_ID, log.events, log.seenAt, null);
}

describe('workflow run thread events', () => {
  test('hides the started card when the run settled', () => {
    const events = [workflowEvent('started', 1), workflowEvent('settled', 2)];
    const cards = cardEventsOf(feedUpdate(THREAD_ID, events, {}, null));
    expect(cards.map((event) => event.clientEventId)).toEqual([`workflow-run-settled:${RUN_ID}`]);
  });

  test('hides the started card on live feeds once settled arrives', () => {
    const feed = liveFeedOf([workflowEvent('started', 1), workflowEvent('settled', 2)]);
    expect(cardEventsOf(feed).map((event) => event.clientEventId)).toEqual([
      `workflow-run-settled:${RUN_ID}`,
    ]);
  });

  test('keeps the started card while the run is still in flight', () => {
    const feed = feedUpdate(THREAD_ID, [workflowEvent('started', 1)], {}, null);
    expect(cardEventsOf(feed).map((event) => event.clientEventId)).toEqual([
      `workflow-run-started:${RUN_ID}`,
    ]);
  });

  test('keeps started cards for different runs', () => {
    const events = [
      workflowEvent('started', 1),
      workflowEvent('settled', 2),
      workflowEvent('started', 3, 'workflow-run-started:run-2'),
    ];
    const cards = cardEventsOf(feedUpdate(THREAD_ID, events, {}, null));
    expect(cards.map((event) => event.clientEventId)).toEqual([
      `workflow-run-settled:${RUN_ID}`,
      'workflow-run-started:run-2',
    ]);
  });
});
