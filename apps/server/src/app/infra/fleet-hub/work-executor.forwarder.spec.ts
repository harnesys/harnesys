import { describe, expect, test } from 'bun:test';
import type { RunEventFeed, SessionEvent } from 'harnesys';
import { startEventForwarder } from './work-executor.util.ts';

function feedOf(events: SessionEvent[]): RunEventFeed {
  return {
    publish: () => {},
    subscribe: async function* () {
      for (const event of events) {
        yield event;
      }
    },
  };
}

describe('startEventForwarder', () => {
  test('forwards live deltas without persisting them', async () => {
    const persisted: SessionEvent[][] = [];
    const frames: Array<{ events: SessionEvent[] }> = [];
    const live = { type: 'text-delta', text: 'hello', runId: 'run-1' } as SessionEvent;
    const usage = {
      type: 'model.usage',
      usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
      text: 'hello',
      runId: 'run-1',
      seq: 1,
    } as SessionEvent;
    startEventForwarder({
      feed: feedOf([live, usage]),
      runId: 'run-1',
      leaseEpoch: 1,
      fromSeq: 0,
      sendFrame: (payload) => {
        frames.push(JSON.parse(payload) as { events: SessionEvent[] });
      },
      persistEvents: (events) => {
        persisted.push(events);
      },
      isCancelled: () => false,
    });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(persisted).toHaveLength(1);
    expect(persisted[0]?.map((event) => event.type)).toEqual(['model.usage']);
    expect(frames[0]?.events.map((event) => event.type)).toEqual(['text-delta', 'model.usage']);
  });
});
