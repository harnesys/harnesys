import { expect, test } from 'bun:test';
import type { PlaceRunHandle } from './work-executor.ts';
import { PlacedRunSessions } from './worker-work-executor.ts';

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

test('cancelOrg cancels only the org runs and waits for their settlement', async () => {
  const cancelled: string[] = [];
  const sessions = new PlacedRunSessions();
  const first = settlementOf();
  const second = settlementOf();
  const other = settlementOf();
  sessions.add('run-a1', 'org-a', handleOf('a1', cancelled), first.promise);
  sessions.add('run-a2', 'org-a', handleOf('a2', cancelled), second.promise);
  sessions.add('run-b', 'org-b', handleOf('b', cancelled), other.promise);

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
