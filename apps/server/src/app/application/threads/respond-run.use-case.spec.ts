import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import type { ActingActor } from '../../domain/approval/approval.ts';
import { RunConflictException } from '../../domain/thread/thread.error.ts';
import {
  MemoryApprovalEvents,
  MemoryApprovalStore,
  MemoryPermissionRules,
} from '../approvals/approval-fakes.ts';
import {
  APPROVAL_ID,
  ASK_ID,
  buildUseCase,
  buildUseCaseWith,
  makeApproval,
  ORG,
  RUN_ID,
  StubExecutor,
  StubOrgTransactions,
  THREAD_ID,
} from './respond-run.use-case.fakes.ts';

const ACTING: ActingActor = { kind: 'user', refId: 'user-1' };

function askEvent(
  askId: string,
  source: 'permission' | 'approve' | 'budget' | 'interrupt' | 'ask_user',
): SessionEvent {
  return {
    type: 'ask',
    seq: 1,
    runId: RUN_ID,
    askId,
    source,
    prompt: 'allow?',
    schema: {},
  } as SessionEvent;
}

describe('RespondRunUseCase', () => {
  test('respond resumes the session of the agent that owns the run and marks resume applied', async () => {
    const store = new MemoryApprovalStore();
    const events = new MemoryApprovalEvents();
    store.seed(makeApproval());
    const executor = new StubExecutor();
    executor.runEvents = [askEvent(ASK_ID, 'permission')];
    const transactions = new StubOrgTransactions();
    const uc = buildUseCaseWith(store, events, { executor, transactions });

    await uc.execute({
      orgId: ORG,
      threadId: THREAD_ID,
      runId: RUN_ID,
      acting: ACTING,
      surface: 'web',
      body: { askId: ASK_ID, payload: { approved: true }, clientEventId: 'ev-agent' },
    });

    expect(executor.sessionCalls).toEqual([{ threadId: THREAD_ID, agentId: 'agent-1' }]);
    expect(transactions.calls).toHaveLength(1);
    const row = await store.get(ORG, APPROVAL_ID);
    expect(row?.status).toBe('approved');
    expect(row?.resumeState).toBe('applied');
  });

  test('respond with approved:true and no rule → approval becomes approved + emit decided', async () => {
    const store = new MemoryApprovalStore();
    const events = new MemoryApprovalEvents();
    store.seed(makeApproval());
    const uc = buildUseCase(store, events);

    await uc.execute({
      orgId: ORG,
      threadId: THREAD_ID,
      runId: RUN_ID,
      acting: ACTING,
      surface: 'web',
      body: { askId: ASK_ID, payload: { approved: true }, clientEventId: 'ev-1' },
    });

    const row = await store.get(ORG, APPROVAL_ID);
    expect(row?.status).toBe('approved');
    expect(row?.decidedByActorId).toBe('actor-1');
    expect(events.emitted).toHaveLength(1);
    expect(events.emitted[0]?.type).toBe('decided');
  });

  test('respond with approved:true and rule → atomically decides and persists rule before session.respond', async () => {
    const store = new MemoryApprovalStore();
    const events = new MemoryApprovalEvents();
    const rules = new MemoryPermissionRules();
    const executor = new StubExecutor();
    const order: string[] = [];
    store.seed(makeApproval());
    executor.respondHandler = async () => {
      const row = await store.get(ORG, APPROVAL_ID);
      expect(row?.status).toBe('approved');
      expect(row?.resumeState).toBe('decided');
      expect(rules.rows).toHaveLength(1);
      order.push('session.respond');
    };
    const uc = buildUseCaseWith(store, events, { executor, rules });

    await uc.execute({
      orgId: ORG,
      threadId: THREAD_ID,
      runId: RUN_ID,
      acting: ACTING,
      surface: 'web',
      body: {
        askId: ASK_ID,
        payload: {
          approved: true,
          scope: 'always',
        },
        clientEventId: 'ev-2',
      },
    });

    const row = await store.get(ORG, APPROVAL_ID);
    expect(row?.status).toBe('approved');
    expect(row?.resumeState).toBe('applied');
    expect(order).toEqual(['session.respond']);
    expect(rules.rows).toHaveLength(1);
    expect(events.emitted).toHaveLength(1);
  });

  test('reject → approval becomes denied + emit decided + markResumeApplied', async () => {
    const store = new MemoryApprovalStore();
    const events = new MemoryApprovalEvents();
    store.seed(makeApproval());
    const uc = buildUseCase(store, events);

    await uc.reject({
      orgId: ORG,
      threadId: THREAD_ID,
      runId: RUN_ID,
      acting: ACTING,
      surface: 'web',
      body: { askId: ASK_ID, clientEventId: 'ev-3' },
    });

    const row = await store.get(ORG, APPROVAL_ID);
    expect(row?.status).toBe('denied');
    expect(row?.resumeState).toBe('applied');
    expect(events.emitted).toHaveLength(1);
    expect(events.emitted[0]?.type).toBe('decided');
  });

  test('ask_user without inbox row — store not touched and session resumed directly', async () => {
    const store = new MemoryApprovalStore();
    const events = new MemoryApprovalEvents();
    const executor = new StubExecutor();
    executor.runEvents = [askEvent('no-approval-for-this', 'ask_user')];
    const uc = buildUseCaseWith(store, events, { executor });

    await uc.execute({
      orgId: ORG,
      threadId: THREAD_ID,
      runId: RUN_ID,
      acting: ACTING,
      surface: 'web',
      body: { askId: 'no-approval-for-this', payload: { text: 'hello' }, clientEventId: 'ev-4' },
    });

    expect(events.emitted).toHaveLength(0);
    expect(executor.respondCalls).toHaveLength(1);
  });

  test('control:wait without approval row continues working directly', async () => {
    const store = new MemoryApprovalStore();
    const events = new MemoryApprovalEvents();
    const executor = new StubExecutor();
    executor.runEvents = [
      {
        type: 'wait.started',
        seq: 1,
        runId: RUN_ID,
        askId: 'wait/1',
        mode: 'gate',
        source: 'wait',
      },
    ];
    const uc = buildUseCaseWith(store, events, { executor });

    await uc.execute({
      orgId: ORG,
      threadId: THREAD_ID,
      runId: RUN_ID,
      acting: ACTING,
      surface: 'web',
      body: { askId: 'wait/1', payload: { ok: true }, clientEventId: 'ev-wait' },
    });

    expect(events.emitted).toHaveLength(0);
    expect(executor.respondCalls).toHaveLength(1);
  });

  test('rejects with 409 Conflict when approval park source has no pending approval row yet', async () => {
    for (const source of ['permission', 'approve', 'budget', 'interrupt'] as const) {
      const store = new MemoryApprovalStore();
      const events = new MemoryApprovalEvents();
      const executor = new StubExecutor();
      executor.runEvents = [askEvent(ASK_ID, source)];
      const uc = buildUseCaseWith(store, events, { executor });

      await expect(
        uc.execute({
          orgId: ORG,
          threadId: THREAD_ID,
          runId: RUN_ID,
          acting: ACTING,
          surface: 'web',
          body: { askId: ASK_ID, payload: { approved: true }, clientEventId: `ev-${source}` },
        }),
      ).rejects.toBeInstanceOf(RunConflictException);

      expect(executor.respondCalls).toHaveLength(0);
      expect(events.emitted).toHaveLength(0);
    }
  });

  test('rejects with 409 Conflict after approval was already decided (denied or approved) without resuming or persisting rules', async () => {
    const store = new MemoryApprovalStore();
    const events = new MemoryApprovalEvents();
    const executor = new StubExecutor();
    const rules = new MemoryPermissionRules();
    store.seed(makeApproval());
    await store.decide(ORG, { approvalId: APPROVAL_ID, decision: 'deny', surface: 'telegram' });
    executor.runEvents = [askEvent(ASK_ID, 'permission')];
    const uc = buildUseCaseWith(store, events, { executor, rules });

    await expect(
      uc.execute({
        orgId: ORG,
        threadId: THREAD_ID,
        runId: RUN_ID,
        acting: ACTING,
        surface: 'web',
        body: {
          askId: ASK_ID,
          payload: { approved: true, scope: 'always' },
          clientEventId: 'ev-after-deny',
        },
      }),
    ).rejects.toBeInstanceOf(RunConflictException);

    expect(executor.respondCalls).toHaveLength(0);
    expect(rules.rows).toHaveLength(0);
    expect(events.emitted).toHaveLength(0);

    await expect(
      uc.reject({
        orgId: ORG,
        threadId: THREAD_ID,
        runId: RUN_ID,
        acting: ACTING,
        surface: 'web',
        body: { askId: ASK_ID, clientEventId: 'ev-5' },
      }),
    ).rejects.toBeInstanceOf(RunConflictException);
    expect(executor.rejectCalls).toHaveLength(0);
  });

  test('concurrent race with DecideApprovalUseCase(deny): loser gets 409, persists no rule, never calls session.respond', async () => {
    const store = new MemoryApprovalStore();
    const events = new MemoryApprovalEvents();
    const executor = new StubExecutor();
    const rules = new MemoryPermissionRules();
    store.seed(makeApproval());
    executor.runEvents = [askEvent(ASK_ID, 'permission')];

    // Simulate DecideApprovalUseCase(deny) winning right before RespondRunUseCase enters its transaction.
    const racingTransactions = new StubOrgTransactions();
    const originalRunInTx = racingTransactions.runInTransaction.bind(racingTransactions);
    racingTransactions.runInTransaction = async <T>(
      orgId: string,
      work: () => Promise<T>,
      label?: string,
    ): Promise<T> => {
      await store.decide(orgId, {
        approvalId: APPROVAL_ID,
        decision: 'deny',
        surface: 'telegram',
        decidedByActorId: 'actor-owner',
      });
      return originalRunInTx(orgId, work, label);
    };

    const uc = buildUseCaseWith(store, events, {
      executor,
      rules,
      transactions: racingTransactions,
    });

    await expect(
      uc.execute({
        orgId: ORG,
        threadId: THREAD_ID,
        runId: RUN_ID,
        acting: ACTING,
        surface: 'web',
        body: {
          askId: ASK_ID,
          payload: { approved: true, scope: 'always' },
          clientEventId: 'ev-race',
        },
      }),
    ).rejects.toBeInstanceOf(RunConflictException);

    expect((await store.get(ORG, APPROVAL_ID))?.status).toBe('denied');
    expect(rules.rows).toHaveLength(0);
    expect(executor.respondCalls).toHaveLength(0);
    expect(events.emitted).toHaveLength(0);
  });
});
