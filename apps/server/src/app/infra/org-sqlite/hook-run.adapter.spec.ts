import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { HookRun } from '@harnesys/contracts';
import type { HookRunInput } from '../../domain/agent/hook-run-store.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import {
  captureThrown,
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../persistence/transaction/org-transaction.fixture.ts';
import { HookRunAdapter } from './hook-run.adapter.ts';

const ORG_ID = 'org-hook-runs';

const RUN_INPUT: HookRunInput = {
  agentId: 'agent-1',
  hookId: 'hook-1',
  event: 'PreToolUse',
  handlerType: 'command',
  status: 'ok',
  durationMs: 42,
  summary: 'checked',
  errorCode: 'E_HOOK',
  effects: [{ kind: 'context', text: 'note' }],
  runId: 'run-1',
  threadId: 'thread-1',
};

describe('HookRunAdapter', () => {
  let harness: OrgTransactionHarness;
  let adapter: HookRunAdapter;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG_ID]);
    bindOrgTransactions(harness.store);
    adapter = new HookRunAdapter(harness.provider);
  });

  afterEach(() => {
    unbindOrgTransactions();
    harness.dispose();
  });

  test('record then list roundtrips the row fields', async () => {
    await adapter.record(ORG_ID, RUN_INPUT);

    const rows = await adapter.list(ORG_ID, 'agent-1', 10);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      agentId: 'agent-1',
      hookId: 'hook-1',
      event: 'PreToolUse',
      handlerType: 'command',
      status: 'ok',
      durationMs: 42,
      summary: 'checked',
      errorCode: 'E_HOOK',
      runId: 'run-1',
      threadId: 'thread-1',
    });
    expect(rows[0]?.effects).toEqual([{ kind: 'context', text: 'note' }]);
    expect(rows[0]?.createdAt).toEqual(expect.any(String));
  });

  test('list isolates the agent and applies the limit', async () => {
    await adapter.record(ORG_ID, RUN_INPUT);
    await adapter.record(ORG_ID, { ...RUN_INPUT, hookId: 'hook-2' });
    await adapter.record(ORG_ID, { ...RUN_INPUT, agentId: 'agent-2' });

    expect(await adapter.list(ORG_ID, 'agent-1', 10)).toHaveLength(2);
    expect(await adapter.list(ORG_ID, 'agent-1', 1)).toHaveLength(1);
    expect(await adapter.list(ORG_ID, 'agent-2', 10)).toHaveLength(1);
    expect(await adapter.list(ORG_ID, 'agent-3', 10)).toEqual([]);
  });

  test('record joins the ambient transaction and rolls back with the body', async () => {
    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_ID, async () => {
        await adapter.record(ORG_ID, RUN_INPUT);
        throw new Error('rollback');
      }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(await adapter.list(ORG_ID, 'agent-1', 10)).toEqual([]);
  });

  test('list inside the transaction sees the uncommitted hook run', async () => {
    let during: HookRun[] = [];
    await harness.store.runInTransaction(ORG_ID, async () => {
      await adapter.record(ORG_ID, RUN_INPUT);
      during = await adapter.list(ORG_ID, 'agent-1', 10);
    });

    expect(during).toHaveLength(1);
    expect(await adapter.list(ORG_ID, 'agent-1', 10)).toHaveLength(1);
  });
});
