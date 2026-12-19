import { describe, expect, test } from 'bun:test';
import type { IssueScriptRun } from '../../domain/issue/issue-script-run.ts';
import { BoardScriptRecoveryService } from './board-script-recovery.service.ts';
import { SilentLogger } from './board-script-run.fixture.ts';

function runOf(id: string): IssueScriptRun {
  return {
    id,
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
    requestedStatus: 'doing',
    status: 'failed',
    outcome: 'failed',
    verdict: null,
    exitCode: null,
    durationMs: 0,
    summary: 'script interrupted by a server restart',
    diagnostics: null,
    stdoutTail: null,
    stderrTail: null,
    cwd: null,
    matchedRuleId: null,
    handledAt: null,
    idempotencyKey: `key-${id}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: '2026-01-01T00:00:00.000Z',
    settledAt: '2026-01-01T00:00:01.000Z',
    updatedAt: '2026-01-01T00:00:01.000Z',
  };
}

describe('BoardScriptRecoveryService', () => {
  test('settles interrupted runs then replays every unhandled settlement through the coordinator', async () => {
    const calls: string[] = [];
    const recovered = runOf('recovered');
    const pending = runOf('pending');
    const service = new BoardScriptRecoveryService(
      { list: () => [{ orgId: 'org-1' }] } as never,
      {
        listUnhandled: async () => {
          calls.push('listUnhandled');
          return [recovered, pending];
        },
      } as never,
      {
        recoverInterrupted: async (orgId: string) => {
          calls.push(`recoverInterrupted:${orgId}`);
          return [recovered];
        },
      } as never,
      {
        handle: async (_orgId: string, run: IssueScriptRun) => {
          calls.push(`handle:${run.id}`);
        },
      } as never,
      new SilentLogger(),
    );
    await service.recover();
    expect(calls).toEqual([
      'recoverInterrupted:org-1',
      'listUnhandled',
      'handle:recovered',
      'handle:pending',
    ]);
  });
});
