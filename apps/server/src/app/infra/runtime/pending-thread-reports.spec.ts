import { describe, expect, test } from 'bun:test';
import { createPendingThreadReports } from './pending-thread-reports.ts';

describe('pending thread reports', () => {
  test('tracks in-flight reports until they settle', async () => {
    const pending = createPendingThreadReports();
    let finish = (): void => {};
    const report = new Promise<void>((resolve) => {
      finish = resolve;
    });
    pending.track('thread-1', report);
    pending.track('thread-1', Promise.resolve());
    expect(pending.count('thread-1')).toBe(2);
    expect(pending.count('thread-2')).toBe(0);
    finish();
    for (let attempt = 0; attempt < 20 && pending.count('thread-1') > 0; attempt += 1) {
      await Bun.sleep(0);
    }
    expect(pending.count('thread-1')).toBe(0);
  });
});
