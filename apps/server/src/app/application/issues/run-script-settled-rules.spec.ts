import { describe, expect, test } from 'bun:test';
import type { RuleAction } from '@harnesys/contracts';
import type { BoardRuleRecord } from '../../domain/issue/board.ts';
import type { IssueScriptRun } from '../../domain/issue/issue-script-run.ts';
import type { ScheduleBoardScriptsInput } from './board-script-run.service.ts';
import { harness, insertIssue, NOW, ORG } from './run-settled-rules.fixtures.ts';

function scriptRun(parts: Partial<IssueScriptRun> = {}): IssueScriptRun {
  return {
    id: 'script-run-1',
    orgId: ORG,
    boardId: 'board-1',
    issueId: 'issue-1',
    ruleId: 'rule-script',
    step: 'validate',
    command: 'true',
    script: { command: 'true', shell: 'bash', timeoutS: 5 },
    phase: 'gate',
    comment: 'always',
    verdicts: ['valid', 'invalid'],
    requestedStatus: 'doing',
    status: 'completed',
    outcome: 'completed',
    verdict: 'valid',
    exitCode: 0,
    durationMs: 3,
    summary: 'ok',
    diagnostics: null,
    stdoutTail: null,
    stderrTail: null,
    cwd: '/tmp',
    matchedRuleId: null,
    handledAt: null,
    idempotencyKey: 'key',
    createdAt: NOW,
    startedAt: NOW,
    settledAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

function validBranch(): BoardRuleRecord {
  return {
    id: 'rule-valid-branch',
    trigger: {
      type: 'script_settled',
      step: 'validate',
      outcomes: ['completed'],
      statusKey: 'doing',
      verdicts: ['valid'],
    },
    conditions: [],
    guards: [],
    actions: [{ type: 'set_status', statusKey: 'done' }],
    position: 0,
    enabled: true,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: NOW,
  };
}

describe('RunSettledRulesUseCase.handleScriptSettled', () => {
  test('routes a completed script verdict through script_settled branch rules', async () => {
    const h = harness([validBranch()]);
    await insertIssue(h, { statusKey: 'doing' }, { requestedStatus: null });
    const result = await h.useCase.handleScriptSettled(ORG, scriptRun());
    expect(result).toEqual({ kind: 'matched', matchedRuleIds: ['rule-valid-branch'] });
    expect(h.issues.rows.get('issue-1')?.statusKey).toBe('done');
    expect(h.events.issueChanges.length).toBeGreaterThan(0);
  });

  test('does not match a different verdict or outcome', async () => {
    const h = harness([validBranch()]);
    await insertIssue(h, { statusKey: 'doing' }, { requestedStatus: null });
    expect(await h.useCase.handleScriptSettled(ORG, scriptRun({ verdict: 'invalid' }))).toEqual({
      kind: 'none',
    });
    expect(
      await h.useCase.handleScriptSettled(
        ORG,
        scriptRun({ outcome: 'failed', status: 'failed', verdict: null }),
      ),
    ).toEqual({ kind: 'none' });
    expect(h.issues.rows.get('issue-1')?.statusKey).toBe('doing');
  });

  test('skips stale script results once the card left the waiting column', async () => {
    const h = harness([validBranch()]);
    await insertIssue(h, { statusKey: 'todo' }, { requestedStatus: null });
    const result = await h.useCase.handleScriptSettled(
      ORG,
      scriptRun({ requestedStatus: 'doing' }),
    );
    expect(result).toEqual({ kind: 'stale' });
    expect(h.issues.rows.get('issue-1')?.statusKey).toBe('todo');
  });
  test('a moved-card cancellation is stale even if the card returned to the column', async () => {
    const h = harness([validBranch()]);
    await insertIssue(h, { statusKey: 'doing' }, { requestedStatus: null });
    const result = await h.useCase.handleScriptSettled(
      ORG,
      scriptRun({
        status: 'cancelled',
        outcome: 'cancelled',
        verdict: null,
        summary: 'script cancelled: card moved from doing to done',
      }),
    );
    expect(result).toEqual({ kind: 'stale' });
    expect(h.issues.rows.get('issue-1')?.statusKey).toBe('doing');
  });

  test('an archived card ignores script results', async () => {
    const h = harness([validBranch()]);
    await insertIssue(
      h,
      { statusKey: 'doing', archivedAt: '2026-12-03T00:00:00.000Z' },
      { requestedStatus: null },
    );
    const result = await h.useCase.handleScriptSettled(ORG, scriptRun());
    expect(result).toEqual({ kind: 'stale' });
    expect(h.issues.rows.get('issue-1')?.statusKey).toBe('doing');
  });

  test('a matched script branch clears the running gate block', async () => {
    const h = harness([validBranch()]);
    await insertIssue(
      h,
      { statusKey: 'doing', blockedReason: 'script gate validate is waiting to run in doing' },
      { requestedStatus: null },
    );
    const result = await h.useCase.handleScriptSettled(ORG, scriptRun());
    expect(result).toEqual({ kind: 'matched', matchedRuleIds: ['rule-valid-branch'] });
    expect(h.issues.rows.get('issue-1')?.blockedReason).toBeNull();
  });

  test('a script_settled branch can schedule the next script step', async () => {
    const scheduled: ScheduleBoardScriptsInput[] = [];
    const scripts = {
      hasActiveGate: async () => false,
      schedule: async (input: ScheduleBoardScriptsInput) => {
        scheduled.push(input);
        return [];
      },
    } as never;
    const chainActions: RuleAction[] = [
      {
        type: 'run_script',
        step: 'notify',
        script: { command: 'true', shell: 'bash', timeoutS: 5 },
        verdicts: ['sent'],
        phase: 'gate',
        comment: 'always',
      },
    ];
    const branch: BoardRuleRecord = {
      ...validBranch(),
      id: 'rule-chain',
      actions: chainActions,
    };
    const h = harness([branch]);
    Object.assign(h.useCase, { scripts });
    await insertIssue(h, { statusKey: 'doing' }, { requestedStatus: null });
    const route = await h.useCase.handleScriptSettled(ORG, scriptRun());
    expect(route).toEqual({ kind: 'matched', matchedRuleIds: ['rule-chain'] });
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]?.issue.statusKey).toBe('doing');
    expect(scheduled[0]?.requests.map((request) => request.step)).toEqual(['notify']);
    expect(scheduled[0]?.sourceToken).toBe('script:script-run-1');
  });
});
