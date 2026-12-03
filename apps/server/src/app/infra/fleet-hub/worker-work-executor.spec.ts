import { expect, test } from 'bun:test';
import {
  isPlacementExpired,
  PlacedRunSessions,
  type PlacementStart,
} from './placed-run-placements.ts';
import type { PlaceRunHandle } from './work-executor.ts';

function handleOf(label: string, cancelled: string[]): PlaceRunHandle {
  return {
    cancel: () => {
      cancelled.push(label);
    },
    resumeAsk: () => Promise.resolve(),
  };
}

function settlementOf(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function started(start: PlacementStart) {
  if (start.kind !== 'start') {
    throw new Error(`expected a placement start, got ${start.kind}`);
  }
  return start.permit;
}

test('expired placements are rejected before they can start a run', () => {
  const now = Date.now();
  expect(isPlacementExpired({ expiresAt: new Date(now - 1_000).toISOString() }, now)).toBe(true);
  expect(isPlacementExpired({ expiresAt: new Date(now + 1_000).toISOString() }, now)).toBe(false);
  expect(isPlacementExpired({ expiresAt: 'not-a-date' }, now)).toBe(true);
});

test('cancelOrg cancels only the org runs and waits for their settlement', async () => {
  const cancelled: string[] = [];
  const sessions = new PlacedRunSessions();
  const first = settlementOf();
  const second = settlementOf();
  const other = settlementOf();
  sessions.add('run-a1', 'org-a', 1, handleOf('a1', cancelled), first.promise);
  sessions.add('run-a2', 'org-a', 1, handleOf('a2', cancelled), second.promise);
  sessions.add('run-b', 'org-b', 1, handleOf('b', cancelled), other.promise);

  let settled = false;
  const cancelledOrg = sessions.cancelOrg('org-a').then(() => {
    settled = true;
  });

  expect(cancelled).toEqual(['a1', 'a2']);
  expect(sessions.get('run-a1')).toBeUndefined();
  expect(sessions.get('run-a2')).toBeUndefined();
  expect(sessions.get('run-b')).toBeDefined();

  await Promise.resolve();
  expect(settled).toBe(false);

  first.resolve();
  await Promise.resolve();
  expect(settled).toBe(false);

  second.resolve();
  await cancelledOrg;
  expect(settled).toBe(true);
});

test('two concurrent places for the same run and lease epoch share one attempt', () => {
  const sessions = new PlacedRunSessions();
  const permit = started(sessions.startPlacement('run-1', 'org-a', 3));
  const attempt = Promise.resolve();
  permit.attach(attempt);

  const duplicate = sessions.startPlacement('run-1', 'org-a', 3);

  expect(duplicate.kind).toBe('await');
  if (duplicate.kind === 'await') {
    expect(duplicate.promise).toBe(attempt);
  }
  permit.finish();
});

test('an older lease epoch never replaces the in-flight or active placement', () => {
  const cancelled: string[] = [];
  const sessions = new PlacedRunSessions();
  const inFlight = started(sessions.startPlacement('run-1', 'org-a', 2));
  inFlight.attach(Promise.resolve());

  expect(sessions.startPlacement('run-1', 'org-a', 1).kind).toBe('ignore');
  expect(inFlight.isCurrent()).toBe(true);

  inFlight.finish();
  const settled = settlementOf();
  sessions.add('run-1', 'org-a', 2, handleOf('active', cancelled), settled.promise);

  expect(sessions.startPlacement('run-1', 'org-a', 1).kind).toBe('ignore');
  expect(sessions.startPlacement('run-1', 'org-a', 2).kind).toBe('ignore');
  expect(cancelled).toEqual([]);
});

test('a stale epoch is ignored after the run settled', () => {
  const sessions = new PlacedRunSessions();
  sessions.markSettled('run-1', 5);

  expect(sessions.startPlacement('run-1', 'org-a', 4).kind).toBe('ignore');
  expect(sessions.startPlacement('run-1', 'org-a', 5).kind).toBe('ignore');
  expect(sessions.startPlacement('run-1', 'org-a', 6).kind).toBe('start');
});

test('concurrent run starts are serialized so the second resume sees the active handle', async () => {
  const sessions = new PlacedRunSessions();
  const resumed: string[] = [];
  const handle: PlaceRunHandle = {
    cancel: () => {},
    resumeAsk: (resume) => {
      resumed.push(resume.askId);
      return Promise.resolve();
    },
  };
  let registered = false;
  const first = sessions.runStart('run-1', async () => {
    await Bun.sleep(10);
    sessions.add('run-1', 'org-a', 1, handle, Promise.resolve());
    registered = true;
  });
  const second = sessions.runStart('run-1', async () => {
    expect(registered).toBe(true);
    const active = sessions.get('run-1');
    expect(active).toBe(handle);
    await active?.resumeAsk({ action: 'respond', askId: 'ask-2', payload: { approved: true } });
  });

  await Promise.all([first, second]);

  expect(resumed).toEqual(['ask-2']);
});

test('a higher lease epoch takes over and cancels the previous placement', () => {
  const cancelled: string[] = [];
  const sessions = new PlacedRunSessions();
  const first = started(sessions.startPlacement('run-1', 'org-a', 1));
  expect(first.isCurrent()).toBe(true);

  const takeover = started(sessions.startPlacement('run-1', 'org-a', 2));

  expect(first.isCurrent()).toBe(false);
  expect(takeover.leaseEpoch).toBe(2);

  first.finish();
  expect(takeover.isCurrent()).toBe(true);

  takeover.finish();
  const settled = settlementOf();
  sessions.add('run-1', 'org-a', 2, handleOf('active', cancelled), settled.promise);
  expect(sessions.startPlacement('run-1', 'org-a', 3).kind).toBe('start');
  expect(cancelled).toEqual(['active']);
});
