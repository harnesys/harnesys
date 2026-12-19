import { describe, expect, test } from 'bun:test';
import type { BoardRuleRecord } from '../../domain/issue/board.ts';
import type { IssueScriptRun } from '../../domain/issue/issue-script-run.ts';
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
    expect(result.matchedRuleIds).toEqual(['rule-valid-branch']);
    expect(h.issues.rows.get('issue-1')?.statusKey).toBe('done');
    expect(h.events.issueChanges.length).toBeGreaterThan(0);
  });

  test('does not match a different verdict or outcome', async () => {
    const h = harness([validBranch()]);
    await insertIssue(h, { statusKey: 'doing' }, { requestedStatus: null });
    expect(
      (await h.useCase.handleScriptSettled(ORG, scriptRun({ verdict: 'invalid' }))).matchedRuleIds,
    ).toEqual([]);
    expect(
      (
        await h.useCase.handleScriptSettled(
          ORG,
          scriptRun({ outcome: 'failed', status: 'failed', verdict: null }),
        )
      ).matchedRuleIds,
    ).toEqual([]);
    expect(h.issues.rows.get('issue-1')?.statusKey).toBe('doing');
  });

  test('skips stale script results once the card left the waiting column', async () => {
    const h = harness([validBranch()]);
    await insertIssue(h, { statusKey: 'todo' }, { requestedStatus: null });
    const result = await h.useCase.handleScriptSettled(
      ORG,
      scriptRun({ requestedStatus: 'doing' }),
    );
    expect(result.matchedRuleIds).toEqual([]);
    expect(h.issues.rows.get('issue-1')?.statusKey).toBe('todo');
  });
});
