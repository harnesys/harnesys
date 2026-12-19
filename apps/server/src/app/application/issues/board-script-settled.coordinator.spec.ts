import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { IssueScriptRun } from '../../domain/issue/issue-script-run.ts';
import { BoardScriptSettleBus } from './board-script-settle-bus.ts';
import { BoardScriptSettledCoordinator } from './board-script-settled.coordinator.ts';

class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(): void {}
}

function runOf(parts: Partial<IssueScriptRun> = {}): IssueScriptRun {
  return {
    id: 'script-run-1',
    orgId: 'org-1',
    boardId: 'board-1',
    issueId: 'issue-1',
    ruleId: 'rule-1',
    step: 'validate',
    command: 'true',
    script: { command: 'true', shell: 'bash', timeoutS: 5 },
    phase: 'gate',
    comment: 'always',
    verdicts: ['valid'],
    requestedStatus: 'n2',
    status: 'failed',
    outcome: 'failed',
    verdict: null,
    exitCode: 1,
    durationMs: 5,
    summary: 'exit 1',
    diagnostics: null,
    stdoutTail: null,
    stderrTail: null,
    cwd: '/tmp',
    matchedRuleId: null,
    idempotencyKey: 'key',
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: '2026-01-01T00:00:00.000Z',
    settledAt: '2026-01-01T00:00:01.000Z',
    updatedAt: '2026-01-01T00:00:01.000Z',
    ...parts,
  };
}

function harness(matchedRuleIds: string[]) {
  const matched: Array<{ id: string; ruleId: string | null }> = [];
  const blocked: Array<{ id: string; blockedReason: string | null }> = [];
  let reconciles = 0;
  const scriptRuns = {
    setMatchedRule: async (_orgId: string, id: string, ruleId: string | null) => {
      matched.push({ id, ruleId });
    },
  } as never;
  const issues = {
    update: async (_orgId: string, id: string, patch: { blockedReason?: string | null }) => {
      blocked.push({ id, blockedReason: patch.blockedReason ?? null });
      return undefined;
    },
  } as never;
  const runSettledRules = {
    handleScriptSettled: async () => ({ matchedRuleIds }),
  } as never;
  const reconcile = {
    execute: async () => {
      reconciles += 1;
    },
  } as never;
  const bus = new BoardScriptSettleBus();
  const coordinator = new BoardScriptSettledCoordinator(
    bus,
    runSettledRules,
    reconcile,
    scriptRuns,
    issues,
    new SilentLogger(),
  );
  return {
    coordinator,
    bus,
    matched,
    blocked,
    reconciles: () => reconciles,
  };
}

describe('BoardScriptSettledCoordinator', () => {
  test('records the matched branch rule and does not continue the gate', async () => {
    const h = harness(['branch-1', 'branch-2']);
    await h.coordinator.handle('org-1', runOf({ status: 'completed', outcome: 'completed' }));
    expect(h.matched).toEqual([{ id: 'script-run-1', ruleId: 'branch-1' }]);
    expect(h.reconciles()).toBe(0);
    expect(h.blocked).toHaveLength(0);
  });

  test('a completed gate with no matching branch continues to reconcile', async () => {
    const h = harness([]);
    await h.coordinator.handle('org-1', runOf({ status: 'completed', outcome: 'completed' }));
    expect(h.reconciles()).toBe(1);
    expect(h.blocked).toHaveLength(0);
  });

  test('a failed gate with no matching branch blocks the card visibly', async () => {
    const h = harness([]);
    await h.coordinator.handle('org-1', runOf());
    expect(h.reconciles()).toBe(0);
    expect(h.blocked).toHaveLength(1);
    expect(h.blocked[0]?.blockedReason).toContain('script step validate failed');
  });

  test('effect scripts never reconcile or block', async () => {
    const h = harness([]);
    await h.coordinator.handle(
      'org-1',
      runOf({ phase: 'effect', status: 'completed', outcome: 'completed' }),
    );
    await h.coordinator.handle('org-1', runOf({ phase: 'effect' }));
    expect(h.reconciles()).toBe(0);
    expect(h.blocked).toHaveLength(0);
  });

  test('subscribes on init and routes bus emissions', async () => {
    const h = harness(['branch-1']);
    h.coordinator.onModuleInit();
    h.bus.emit('org-1', runOf({ status: 'completed', outcome: 'completed' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(h.matched).toEqual([{ id: 'script-run-1', ruleId: 'branch-1' }]);
    h.coordinator.onModuleDestroy();
  });
});
