import { describe, expect, test } from 'bun:test';
import { ApprovalValidationException } from '../../domain/approval/approval.error.ts';
import { APPROVAL_TEST_ACTING } from './approval-authority.fakes.ts';
import { buildDecideApproval, StoreStub, shellRowsOf } from './decide-approval.fixture.ts';

const build = () => buildDecideApproval();

describe('DecideApprovalUseCase rule persistence', () => {
  test('approve with agent rule records a shell command rule', async () => {
    const { useCase, store, rules, agents, modes } = build();
    const result = await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'approve',
        surface: 'web',
        rule: { kind: 'program', pattern: 'bun *', target: 'agent' },
      },
    });
    expect(result.winner).toBe(true);
    expect(store.decidedByActorIds).toEqual(['actor-1']);
    expect(shellRowsOf(rules).map((row) => row.pattern)).toEqual(['bun *']);
    expect(shellRowsOf(rules)[0]?.decidedBy).toBe('web');
    expect(agents.updates).toHaveLength(0);
    expect(modes.updates).toHaveLength(0);
  });

  test('duplicate pattern is not duplicated', async () => {
    const { useCase, rules } = build();
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'approve',
        surface: 'web',
        rule: { kind: 'exact', pattern: 'git status', target: 'agent' },
      },
    });
    expect(rules.rows).toHaveLength(1);
  });

  test('floor pattern throws and persists nothing', async () => {
    const { useCase, store, rules, agents, modes } = build();
    const promise = useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'approve',
        surface: 'web',
        rule: { kind: 'prefix', pattern: 'rm -rf /*', target: 'agent' },
      },
    });
    await expect(promise).rejects.toBeInstanceOf(ApprovalValidationException);
    expect(store.decided).toHaveLength(0);
    expect(rules.rows).toHaveLength(0);
    expect(agents.updates).toHaveLength(0);
    expect(modes.updates).toHaveLength(0);
  });

  test('approve_once with a rule persists nothing', async () => {
    const { useCase, rules, agents, modes } = build();
    const result = await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'approve_once',
        surface: 'web',
        rule: { kind: 'program', pattern: 'bun *', target: 'agent' },
      },
    });
    expect(result.winner).toBe(true);
    expect(rules.rows).toHaveLength(0);
    expect(agents.updates).toHaveLength(0);
    expect(modes.updates).toHaveLength(0);
  });

  test('deny with a rule persists nothing', async () => {
    const { useCase, rules, agents, modes } = build();
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'deny',
        surface: 'web',
        rule: { kind: 'program', pattern: 'bun *', target: 'agent' },
      },
    });
    expect(rules.rows).toHaveLength(0);
    expect(agents.updates).toHaveLength(0);
    expect(modes.updates).toHaveLength(0);
  });

  test('global rule lands org-wide with a default mode', async () => {
    const { useCase, rules, agents, modes } = build();
    agents.agent = agents.agent ? { ...agents.agent, defaultModeId: 'plan' } : agents.agent;
    const result = await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'approve',
        surface: 'web',
        rule: { kind: 'program', pattern: 'bun *', target: 'global' },
      },
    });
    expect(result.winner).toBe(true);
    expect(rules.rows.map((row) => row.agentId)).toEqual([null]);
    expect(modes.updates).toHaveLength(0);
    expect(agents.updates).toHaveLength(0);
  });

  test('global rule falls back to the agent without a default mode', async () => {
    const { useCase, rules, agents, modes } = build();
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'approve',
        surface: 'web',
        rule: { kind: 'program', pattern: 'bun *', target: 'global' },
      },
    });
    expect(rules.rows.map((row) => row.agentId)).toEqual(['agent-1']);
    expect(modes.updates).toHaveLength(0);
    expect(agents.updates).toHaveLength(0);
  });
});

test('a losing decide reports the stored applied state instead of decided', async () => {
  const { useCase, store } = build();
  if (store.row === null) {
    throw new Error('approval row fixture is missing');
  }
  store.row = { ...store.row, status: 'approved', resumeState: 'applied' };
  store.decide = async () => ({ winner: false, status: 'approved' });
  const result = await useCase.execute({
    orgId: 'org-1',
    approvalId: 'approval-1',
    acting: APPROVAL_TEST_ACTING,
    body: { decision: 'approve', surface: 'web' },
  });
  expect(result).toEqual({
    winner: false,
    status: 'approved',
    resumed: true,
    resumeState: 'applied',
  });
});

describe('DecideApprovalUseCase operation persistence', () => {
  function withOps(store: StoreStub): void {
    if (store.row) {
      store.row = { ...store.row, context: { source: 'permission', ops: ['network'] } };
    }
  }

  test('approve with always scope records the operation rule', async () => {
    const { useCase, store, rules, agents } = build();
    withOps(store);
    const result = await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve', surface: 'web', scope: 'always' },
    });
    expect(result.winner).toBe(true);
    expect(await rules.hasOperation('org-1', 'agent-1', 'network')).toBe(true);
    expect(rules.rows[0]?.decidedBy).toBe('web');
    expect(agents.updates).toHaveLength(0);
  });

  test('approve without scope stays ephemeral', async () => {
    const { useCase, store, rules } = build();
    withOps(store);
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve', surface: 'web' },
    });
    expect(rules.rows).toHaveLength(0);
  });

  test('run scope keeps the gate ephemeral', async () => {
    const { useCase, store, rules } = build();
    withOps(store);
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve', surface: 'web', scope: 'run' },
    });
    expect(rules.rows).toHaveLength(0);
  });

  test('approve_once never persists', async () => {
    const { useCase, store, rules } = build();
    withOps(store);
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve_once', surface: 'web' },
    });
    expect(rules.rows).toHaveLength(0);
  });
});
