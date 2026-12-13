import { describe, expect, test } from 'bun:test';
import { fixture, ORG, pendingRow, selected } from './place-pending-run.capacity.fixtures.ts';

describe('placement admission', () => {
  test('one pass admits only the runs the limit allows and keeps the rest waiting', async () => {
    const parts = fixture(1);
    const first = await parts.placements.upsert(pendingRow('run-1'));
    const second = await parts.placements.upsert(pendingRow('run-2'));

    expect(
      await parts.useCase.execute({ orgId: ORG, pending: first, decision: selected('run-1') }),
    ).toBe('placed');
    expect(
      await parts.useCase.execute({ orgId: ORG, pending: second, decision: selected('run-2') }),
    ).toBe('skipped');

    expect(parts.executor.retried).toEqual(['run-1']);
    expect(parts.executor.written.get('thread-run-2')).toBeUndefined();
    const waiting = parts.placements.rows.get('run-2');
    expect(waiting?.lastReason).toContain('queued: 1 of 1 runs busy');
    expect(parts.placements.ownerOf('run-2')).toBeUndefined();

    const retry = await parts.placements.upsert(waiting ?? second);
    expect(
      await parts.useCase.execute({ orgId: ORG, pending: retry, decision: selected('run-2') }),
    ).toBe('skipped');
    expect(parts.executor.retried).toEqual(['run-1']);
  });
});
