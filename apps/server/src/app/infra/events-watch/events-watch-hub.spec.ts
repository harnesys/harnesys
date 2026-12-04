import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { EventsWatchResyncFrame } from '@harnesys/studio-shared';
import { serializeFrame } from '../../domain/events-watch/events-watch-frame.ts';
import type { EventsWatchFrame } from './events-watch.frames.ts';
import { EventsWatchHub, type EventsWatchHubOptions } from './events-watch-hub.ts';

class TestLogger extends Logger {
  readonly warnings: Array<{ fields: object; message: string }> = [];

  child(_context: string): Logger {
    return this;
  }

  info(_obj: object, _msg: string): void {}

  debug(_obj: object, _msg: string): void {}

  warn(fields: object, message: string): void {
    this.warnings.push({ fields, message });
  }

  error(_obj: object, _msg: string): void {}
}

function makeHub(options: EventsWatchHubOptions = {}): EventsWatchHub {
  return new EventsWatchHub(options, new TestLogger());
}

function resyncOf(frames: EventsWatchFrame[]): EventsWatchResyncFrame {
  const frame = frames[0];
  if (!frame) {
    throw new Error('missing resync frame');
  }
  return JSON.parse(frame.data) as EventsWatchResyncFrame;
}

function seqsOf(frames: EventsWatchFrame[]): number[] {
  return frames.map((frame) => frame.seq);
}

describe('EventsWatchHub', () => {
  test('publishes monotonic sequence numbers to live subscribers', () => {
    const hub = makeHub();
    const subscription = hub.subscribe('org-a', null);

    hub.publish('org-a', 'desk', { n: 1 });
    hub.publish('org-a', 'desk', { n: 2 });

    expect(seqsOf(subscription.drain())).toEqual([1, 2]);
  });

  test('replays frames after the client cursor', () => {
    const hub = makeHub();
    hub.publish('org-a', 'desk', { n: 1 });
    hub.publish('org-a', 'desk', { n: 2 });
    hub.publish('org-a', 'desk', { n: 3 });

    const subscription = hub.subscribe('org-a', null, 1);

    expect(seqsOf(subscription.drain())).toEqual([2, 3]);
  });

  test('emits a resync when the cursor is older than the ring', () => {
    const hub = makeHub({ maxFrames: 2 });
    hub.publish('org-a', 'desk', { n: 1 });
    hub.publish('org-a', 'desk', { n: 2 });
    hub.publish('org-a', 'desk', { n: 3 });

    const frames = hub.subscribe('org-a', null, 0).drain();

    expect(frames).toHaveLength(1);
    expect(frames[0]?.topic).toBe('resync');
    expect(resyncOf(frames)).toEqual({ orgId: 'org-a', latestSeq: 3, reason: 'gap' });
  });

  test('keeps organizations isolated', () => {
    const hub = makeHub();
    const orgA = hub.subscribe('org-a', null, 0);
    const orgB = hub.subscribe('org-b', null, 0);

    hub.publish('org-a', 'desk', { org: 'a' });
    hub.publish('org-b', 'desk', { org: 'b' });

    expect(seqsOf(orgA.drain())).toEqual([1]);
    expect(seqsOf(orgB.drain())).toEqual([1]);
  });

  test('caps a slow subscriber queue and replaces it with one resync', () => {
    const hub = makeHub({ maxSubscriberFrames: 2 });
    const subscription = hub.subscribe('org-a', null);

    hub.publish('org-a', 'desk', { n: 1 });
    hub.publish('org-a', 'desk', { n: 2 });
    hub.publish('org-a', 'desk', { n: 3 });

    const frames = subscription.drain();

    expect(frames).toHaveLength(1);
    expect(frames[0]?.topic).toBe('resync');
    expect(resyncOf(frames)).toEqual({ orgId: 'org-a', latestSeq: 3, reason: 'slow' });
  });

  test('emits a resync when the cursor is ahead of the latest frame', () => {
    const hub = makeHub();
    hub.publish('org-a', 'desk', { n: 1 });
    hub.publish('org-a', 'desk', { n: 2 });

    const frames = hub.subscribe('org-a', null, 5).drain();

    expect(frames).toHaveLength(1);
    expect(frames[0]?.topic).toBe('resync');
    expect(resyncOf(frames)).toEqual({ orgId: 'org-a', latestSeq: 2, reason: 'ahead' });
  });

  test('evicts frames over the byte budget and resyncs the gap', () => {
    const hub = makeHub({ maxBytes: 32 });
    hub.publish('org-a', 'desk', { payload: 'x'.repeat(64) });

    const frames = hub.subscribe('org-a', null, 0).drain();

    expect(frames).toHaveLength(1);
    expect(resyncOf(frames)).toEqual({ orgId: 'org-a', latestSeq: 1, reason: 'gap' });
  });

  test('delivers org audience frames to every subscriber', () => {
    const hub = makeHub();
    const anonymous = hub.subscribe('org-a', null);
    const actorA = hub.subscribe('org-a', 'actor-a');
    const actorB = hub.subscribe('org-a', 'actor-b');

    hub.publish('org-a', 'desk', { n: 1 });

    expect(seqsOf(anonymous.drain())).toEqual([1]);
    expect(seqsOf(actorA.drain())).toEqual([1]);
    expect(seqsOf(actorB.drain())).toEqual([1]);
  });

  test('delivers actor-scoped frames only to matching actors and never to a null actor', () => {
    const hub = makeHub();
    const anonymous = hub.subscribe('org-a', null);
    const actorA = hub.subscribe('org-a', 'actor-a');
    const actorB = hub.subscribe('org-a', 'actor-b');

    hub.publish('org-a', 'notifications', { n: 1 }, { kind: 'actors', actorIds: ['actor-a'] });
    hub.publish(
      'org-a',
      'approval',
      { n: 2 },
      { kind: 'actors', actorIds: ['actor-b', 'actor-c'] },
    );

    expect(seqsOf(actorA.drain())).toEqual([1]);
    expect(seqsOf(actorB.drain())).toEqual([2]);
    expect(anonymous.drain()).toEqual([]);
  });

  test('replay applies the audience filter and leaves monotonic sequence gaps', () => {
    const hub = makeHub();
    hub.publish('org-a', 'desk', { n: 1 });
    hub.publish('org-a', 'notifications', { n: 2 }, { kind: 'actors', actorIds: ['actor-a'] });
    hub.publish('org-a', 'desk', { n: 3 });
    hub.publish('org-a', 'approval', { n: 4 }, { kind: 'actors', actorIds: ['actor-b'] });

    expect(seqsOf(hub.subscribe('org-a', 'actor-a', 0).drain())).toEqual([1, 2, 3]);
    expect(seqsOf(hub.subscribe('org-a', 'actor-b', 0).drain())).toEqual([1, 3, 4]);
    expect(seqsOf(hub.subscribe('org-a', null, 0).drain())).toEqual([1, 3]);
    expect(seqsOf(hub.subscribe('org-a', 'actor-b', 1).drain())).toEqual([3, 4]);
  });

  test('drops sensitive topics published without an audience and logs the drop', () => {
    const logger = new TestLogger();
    const hub = new EventsWatchHub({}, logger);
    const subscription = hub.subscribe('org-a', null);

    hub.publish('org-a', 'notifications', { n: 1 });
    hub.publish('org-a', 'approval', { n: 2 });
    hub.publish('org-a', 'notification.created', { n: 3 });
    hub.publish('org-a', 'approval.pending', { n: 4 });

    expect(subscription.drain()).toEqual([]);
    expect(logger.warnings.filter((entry) => entry.message === 'sse.frame.dropped')).toHaveLength(
      4,
    );

    hub.publish('org-a', 'desk', { n: 5 });

    expect(seqsOf(subscription.drain())).toEqual([1]);
  });

  test('delivers a sensitive topic with an explicit org audience', () => {
    const hub = makeHub();
    const anonymous = hub.subscribe('org-a', null);
    const actor = hub.subscribe('org-a', 'actor-a');

    hub.publish('org-a', 'notifications', { n: 1 }, { kind: 'org' });

    expect(seqsOf(anonymous.drain())).toEqual([1]);
    expect(seqsOf(actor.drain())).toEqual([1]);
  });

  test('serializes frames without the audience field', () => {
    const hub = makeHub();
    const subscription = hub.subscribe('org-a', 'actor-a');

    hub.publish('org-a', 'desk', { n: 1 }, { kind: 'actors', actorIds: ['actor-a'] });
    const frame = subscription.drain()[0];
    if (!frame) {
      throw new Error('missing frame');
    }

    expect(frame.audience).toEqual({ kind: 'actors', actorIds: ['actor-a'] });
    expect(serializeFrame(frame)).toBe('id: 1\nevent: desk\ndata: {"n":1}\n\n');
  });
});
