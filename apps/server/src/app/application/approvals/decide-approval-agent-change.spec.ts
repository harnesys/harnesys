import { describe, expect, test } from 'bun:test';
import { APPROVAL_TEST_ACTING } from './approval-authority.fakes.ts';
import { buildAgentChange } from './decide-approval.fixture.ts';

describe('DecideApprovalUseCase agent_change wake', () => {
  test('approve applies the change and wakes the requesting thread with the outcome', async () => {
    const { useCase, executor, handler } = buildAgentChange();
    const result = await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve', surface: 'web' },
    });
    expect(result.winner).toBe(true);
    expect(handler.approved).toEqual(['approval-1']);
    expect(executor.enqueued).toHaveLength(1);
    expect(executor.enqueued[0]).toMatchObject({
      threadId: 'thread-1',
      targetAgentIds: ['agent-requester'],
      origin: 'approval',
      clientEventId: 'approval-decision:approval-1',
    });
    expect(executor.enqueued[0]?.text).toContain('Approved your capability change change-1');
    expect(executor.enqueued[0]?.text).toContain('takes effect from the next run');
  });

  test('deny applies the denial and wakes the thread with the denial outcome', async () => {
    const { useCase, executor, handler } = buildAgentChange();
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'deny', surface: 'web' },
    });
    expect(handler.denied).toEqual(['approval-1']);
    expect(executor.enqueued[0]?.text).toContain('Denied your capability change change-1');
    expect(executor.enqueued[0]?.text).toContain('Nothing was applied');
  });

  test('a threadless approval applies without a wake', async () => {
    const { useCase, store, executor } = buildAgentChange();
    if (store.row !== null) {
      store.row = { ...store.row, threadId: null };
    }
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve', surface: 'web' },
    });
    expect(executor.enqueued).toHaveLength(0);
  });
});
