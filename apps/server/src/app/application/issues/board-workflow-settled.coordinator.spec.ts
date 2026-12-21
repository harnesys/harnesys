import { describe, expect, test } from 'bun:test';
import type { IssueWorkflowRun } from '../../domain/issue/issue-workflow-run.ts';
import { IssueWorkflowRunMemoryAdapter } from '../../infra/issues/issue-workflow-run-memory.adapter.ts';
import { SilentLogger } from './board-workflow-run.fixtures.spec.ts';
import { BoardWorkflowSettleBus } from './board-workflow-settle-bus.ts';
import { BoardWorkflowSettledCoordinator } from './board-workflow-settled.coordinator.ts';

const ORG = 'org-1';
const RULE_ID = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-12-03T00:00:00.000Z';

function runOf(parts: Partial<IssueWorkflowRun> = {}): IssueWorkflowRun {
  return {
    id: 'workflow-run-1',
    orgId: ORG,
    boardId: 'board-1',
    issueId: 'issue-1',
    ruleId: RULE_ID,
    step: 'audit',
    phase: 'gate',
    workflowId: '99999999-9999-4999-8999-999999999999',
    workflowVersionId: '88888888-8888-4888-8888-888888888888',
    workflowVersion: 2,
    workflowName: 'Audit',
    runId: '77777777-7777-4777-8777-777777777777',
    requestedStatus: 'review',
    status: 'failed',
    outcome: 'failed',
    verdict: null,
    result: null,
    error: null,
    matchedRuleId: null,
    handledAt: null,
    idempotencyKey: 'key',
    comment: 'always',
    verdicts: ['pass'],
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

async function harness(
  route: { kind: 'matched'; matchedRuleIds: string[] } | { kind: 'none' } | { kind: 'stale' },
  run: IssueWorkflowRun = runOf(),
) {
  const repo = new IssueWorkflowRunMemoryAdapter();
  const inserted = await repo.insert({
    id: run.id,
    orgId: ORG,
    boardId: 'board-1',
    issueId: 'issue-1',
    ruleId: run.ruleId,
    step: run.step,
    phase: run.phase,
    workflowId: run.workflowId,
    workflowVersionId: run.workflowVersionId,
    workflowVersion: run.workflowVersion,
    workflowName: run.workflowName,
    runId: run.runId,
    requestedStatus: run.requestedStatus,
    idempotencyKey: run.idempotencyKey,
    comment: run.comment,
    verdicts: run.verdicts,
    createdAt: NOW,
    updatedAt: NOW,
  });
  await repo.settle(ORG, inserted.id, {
    outcome: run.outcome ?? 'failed',
    verdict: run.verdict,
    result: run.result,
    error: run.error,
    settledAt: NOW,
    updatedAt: NOW,
  });
  let issue = {
    id: 'issue-1',
    statusKey: 'review',
    archivedAt: null,
    blockedReason: null as string | null,
  };
  const updates: Array<{ blockedReason: string | null }> = [];
  const issues = {
    findById: async () => issue,
    update: async (_orgId: string, _id: string, patch: { blockedReason?: string | null }) => {
      issue = { ...issue, blockedReason: patch.blockedReason ?? null };
      if (patch.blockedReason !== undefined) {
        updates.push({ blockedReason: patch.blockedReason });
      }
      return issue;
    },
  };
  const matched: Array<string | null> = [];
  const runSettledRules = {
    handleWorkflowSettled: async (
      _orgId: string,
      _run: IssueWorkflowRun,
      options?: { onMatched?: (ruleId: string | null) => Promise<void> | void },
    ) => {
      if (route.kind === 'matched') {
        await options?.onMatched?.(route.matchedRuleIds[0] ?? null);
      }
      return route;
    },
  };
  const reconciles: Array<{ orgId: string; issueId: string; bypassScriptGate?: boolean }> = [];
  const reconcile = {
    execute: async (request: { orgId: string; issueId: string; bypassScriptGate?: boolean }) => {
      reconciles.push(request);
    },
  };
  const bus = new BoardWorkflowSettleBus();
  const coordinator = new BoardWorkflowSettledCoordinator(
    bus,
    runSettledRules as never,
    reconcile as never,
    repo,
    issues as never,
    new SilentLogger(),
  );
  coordinator.onModuleInit();
  return { repo, coordinator, bus, issues, updates, matched, reconciles, getIssue: () => issue };
}

async function firstRun(repo: IssueWorkflowRunMemoryAdapter): Promise<IssueWorkflowRun> {
  const [run] = await repo.listByIssue(ORG, 'issue-1');
  if (run === undefined) {
    throw new Error('expected a stored workflow run');
  }
  return run;
}

describe('BoardWorkflowSettledCoordinator', () => {
  test('matched branch records matchedRuleId and handledAt idempotently', async () => {
    const h = await harness({ kind: 'matched', matchedRuleIds: [RULE_ID] });
    const run = await firstRun(h.repo);
    h.bus.emit(ORG, run);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const stored = await h.repo.findById(ORG, run.id);
    if (stored === undefined) {
      throw new Error('expected stored workflow run');
    }
    expect(stored.matchedRuleId).toBe(RULE_ID);
    expect(stored.handledAt).not.toBeNull();
    await h.coordinator.handle(ORG, stored);
    expect(h.reconciles).toHaveLength(0);
  });

  test('completed gate without a branch clears workflow block and re-reconciles', async () => {
    const h = await harness({ kind: 'none' }, runOf({ outcome: 'completed', status: 'completed' }));
    const run = await firstRun(h.repo);
    await h.coordinator.handle(ORG, run);
    expect(h.reconciles).toEqual([{ orgId: ORG, issueId: 'issue-1', bypassScriptGate: true }]);
    expect(h.getIssue().blockedReason).toBeNull();
  });

  test('failed gate without a branch blocks the card with the workflow gate reason', async () => {
    const h = await harness({ kind: 'none' }, runOf({ outcome: 'timeout', status: 'timeout' }));
    const run = await firstRun(h.repo);
    await h.coordinator.handle(ORG, run);
    expect(h.getIssue().blockedReason).toBe(
      'workflow gate audit timeout has no matching workflow_settled branch; fix the rule or move the card',
    );
    expect(h.reconciles).toHaveLength(0);
  });

  test('stale settlement is marked handled without re-reconciling or blocking', async () => {
    const h = await harness({ kind: 'stale' });
    const run = await firstRun(h.repo);
    await h.coordinator.handle(ORG, run);
    const stored = await h.repo.findById(ORG, run.id);
    expect(stored?.handledAt).not.toBeNull();
    expect(h.reconciles).toHaveLength(0);
    expect(h.updates).toHaveLength(0);
  });
});
