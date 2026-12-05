import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { eachSurfaceDialect, seedOrg } from './org-surfaces.fixture.ts';

eachSurfaceDialect((harness) => {
  describe('hook runs', () => {
    beforeAll(() => {
      bindOrgTransactions(harness.transactions);
    });

    afterAll(() => {
      unbindOrgTransactions();
    });

    test('append-only records are scoped by org and agent', async () => {
      const orgA = await seedOrg(harness, 'hooks-a');
      const orgB = await seedOrg(harness, 'hooks-b');
      for (const [index, status] of ['ok', 'failed', 'blocked'].entries()) {
        await harness.hooks.record(orgA, {
          agentId: 'agent-1',
          hookId: `hook-${index}`,
          event: 'Stop',
          handlerType: 'prompt',
          status: status as 'ok' | 'failed' | 'blocked',
          durationMs: index,
          effects: index === 2 ? [{ kind: 'block', reason: 'no' }] : [],
        });
      }
      await harness.hooks.record(orgB, {
        agentId: 'agent-1',
        hookId: 'hook-b',
        event: 'Stop',
        handlerType: 'prompt',
        status: 'ok',
        durationMs: 1,
        effects: [],
      });
      const runs = await harness.hooks.list(orgA, 'agent-1', 10);
      expect(runs).toHaveLength(3);
      expect(runs.find((run) => run.status === 'blocked')?.effects).toEqual([
        { kind: 'block', reason: 'no' },
      ]);
      expect(await harness.hooks.list(orgA, 'agent-2', 10)).toEqual([]);
      expect(await harness.hooks.list(orgB, 'agent-1', 10)).toHaveLength(1);
    });
  });
});
