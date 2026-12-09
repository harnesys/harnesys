import { describe, expect, test } from 'bun:test';
import { APPROVAL_TEST_ACTING } from './approval-authority.fakes.ts';
import { buildAgentChange } from './decide-approval.fixture.ts';

describe('DecideApprovalUseCase agent_change decision', () => {
  test('approve applies the change, ends the park and wakes the thread with a system event', async () => {
    const { useCase, executor, handler } = buildAgentChange();
    const result = await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve', surface: 'web' },
    });
    expect(result.winner).toBe(true);
    expect(handler.approved).toEqual(['approval-1']);
    expect(executor.lifecycleState.transitions).toEqual([
      expect.objectContaining({ from: 'needs_input', to: 'completed' }),
    ]);
    expect(executor.drained).toEqual(['thread-1']);
    expect(executor.enqueued).toHaveLength(1);
    expect(executor.enqueued[0]).toMatchObject({
      threadId: 'thread-1',
      targetAgentIds: ['agent-requester'],
      origin: 'approval',
      clientEventId: 'agent-change-decision:approval-1',
    });
    expect(executor.enqueued[0]?.text).toContain('kind="approval"');
    expect(executor.enqueued[0]?.text).toContain('Capability change approved');
    expect(executor.enqueued[0]?.text).toContain('in effect from this run');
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
    expect(executor.enqueued[0]?.text).toContain('Capability change denied');
    expect(executor.enqueued[0]?.text).toContain('nothing was applied');
  });

  test('approve once is not a valid agent_change decision', async () => {
    const { useCase, handler } = buildAgentChange();
    await expect(
      useCase.execute({
        orgId: 'org-1',
        approvalId: 'approval-1',
        acting: APPROVAL_TEST_ACTING,
        body: { decision: 'approve_once', surface: 'web' },
      }),
    ).rejects.toThrow('agent_change approvals support approve or deny only');
    expect(handler.approved).toHaveLength(0);
  });

  test('a pending approval whose run already ended is decided without waking a run', async () => {
    const { useCase, executor, handler } = buildAgentChange();
    executor.lifecycleState.status = 'completed';
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve', surface: 'web' },
    });
    expect(handler.approved).toEqual(['approval-1']);
    expect(executor.enqueued).toHaveLength(0);
    expect(executor.lifecycleState.transitions).toHaveLength(0);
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
