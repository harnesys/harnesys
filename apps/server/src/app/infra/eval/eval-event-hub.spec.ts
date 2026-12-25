import { describe, expect, test } from 'bun:test';
import type { EvalEventFrame } from '@harnesys/contracts';
import { buildEvalBenchChange } from '../../domain/eval/eval-bench-change.ts';
import { emptyEvalRunStats } from '../../domain/eval/eval-stats.ts';
import type { EventsWatchSubscription } from '../../domain/events-watch/events-watch-hub.port.ts';
import { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';
import { EvalEventHub } from './eval-event-hub.ts';

const ORG_ID = 'org-1';
const BENCH_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_BENCH_ID = '22222222-2222-4222-8222-222222222222';

function frame(seq: number, benchId = BENCH_ID): EvalEventFrame {
  return {
    seq,
    benchId,
    participantId: '33333333-3333-4333-8333-333333333333',
    runId: '44444444-4444-4444-8444-444444444444',
    at: '2026-12-19T00:00:00.000Z',
    event: { type: 'run.started' },
    runStats: emptyEvalRunStats(),
  };
}

class FakeWatchHub extends EventsWatchHubPort {
  readonly published: Array<{ orgId: string; topic: string; data: unknown }> = [];

  publish(orgId: string, topic: string, data: unknown): void {
    this.published.push({ orgId, topic, data });
  }

  resync(): void {}

  subscribe(): EventsWatchSubscription {
    return { drain: () => [], close: () => {} };
  }
}

describe('EvalEventHub', () => {
  test('delivers run frames and changes only to matching bench subscribers', () => {
    const hub = new EvalEventHub();
    const frames: EvalEventFrame[] = [];
    const changes: ReturnType<typeof buildEvalBenchChange>[] = [];
    let framePushes = 0;
    let changePushes = 0;
    const frameSub = hub.subscribe(ORG_ID, BENCH_ID, () => {
      framePushes += 1;
    });
    const changeSub = hub.subscribeChanges(ORG_ID, BENCH_ID, () => {
      changePushes += 1;
    });

    hub.publish(ORG_ID, BENCH_ID, frame(1));
    hub.publish(ORG_ID, OTHER_BENCH_ID, frame(1, OTHER_BENCH_ID));
    frames.push(...frameSub.drain());

    const change = buildEvalBenchChange(BENCH_ID, 'run.updated', {
      participantId: '33333333-3333-4333-8333-333333333333',
      runId: '44444444-4444-4444-8444-444444444444',
    });
    hub.publishChange(ORG_ID, BENCH_ID, change);
    hub.publishChange(
      ORG_ID,
      OTHER_BENCH_ID,
      buildEvalBenchChange(OTHER_BENCH_ID, 'bench.updated'),
    );
    changes.push(...changeSub.drain());

    expect(frames.map((item) => item.seq)).toEqual([1]);
    expect(framePushes).toBe(1);
    expect(changes).toEqual([change]);
    expect(changePushes).toBe(1);
    expect(frameSub.drain()).toEqual([]);
    expect(changeSub.drain()).toEqual([]);

    frameSub.close();
    changeSub.close();
    expect(frameSub.closed()).toBe(true);
    expect(changeSub.closed()).toBe(true);

    const pushesAfterClose = changePushes;
    hub.publishChange(ORG_ID, BENCH_ID, buildEvalBenchChange(BENCH_ID, 'bench.deleted'));
    expect(changePushes).toBe(pushesAfterClose);
  });

  test('closeAll closes both kinds of subscribers', () => {
    const hub = new EvalEventHub();
    const frameSub = hub.subscribe(ORG_ID, BENCH_ID, () => {});
    const changeSub = hub.subscribeChanges(ORG_ID, BENCH_ID, () => {});

    hub.closeAll();

    expect(frameSub.closed()).toBe(true);
    expect(changeSub.closed()).toBe(true);
  });

  test('publishes bench changes to the org-wide evals.changed watch topic', () => {
    const watchHub = new FakeWatchHub();
    const hub = new EvalEventHub(watchHub);
    const change = buildEvalBenchChange(BENCH_ID, 'bench.reset');

    hub.publishChange(ORG_ID, BENCH_ID, change);

    expect(watchHub.published).toEqual([
      { orgId: ORG_ID, topic: 'evals.changed', data: { orgId: ORG_ID, ...change } },
    ]);
  });

  test('notifies org-wide frame and change listeners even without bench subscribers', () => {
    const hub = new EvalEventHub();
    const frames: Array<{ orgId: string; benchId: string; seq: number }> = [];
    const changes: Array<{ orgId: string; benchId: string; kind: string }> = [];
    const offFrames = hub.subscribeAllFrames((orgId, benchId, item) => {
      frames.push({ orgId, benchId, seq: item.seq });
    });
    const offChanges = hub.subscribeAllChanges((orgId, benchId, change) => {
      changes.push({ orgId, benchId, kind: change.kind });
    });

    hub.publish(ORG_ID, BENCH_ID, frame(1));
    hub.publishChange(ORG_ID, BENCH_ID, buildEvalBenchChange(BENCH_ID, 'bench.reset'));

    expect(frames).toEqual([{ orgId: ORG_ID, benchId: BENCH_ID, seq: 1 }]);
    expect(changes).toEqual([{ orgId: ORG_ID, benchId: BENCH_ID, kind: 'bench.reset' }]);

    offFrames();
    offChanges();
    hub.publish(ORG_ID, BENCH_ID, frame(2));
    hub.publishChange(ORG_ID, BENCH_ID, buildEvalBenchChange(BENCH_ID, 'bench.deleted'));
    expect(frames).toHaveLength(1);
    expect(changes).toHaveLength(1);
  });
});
