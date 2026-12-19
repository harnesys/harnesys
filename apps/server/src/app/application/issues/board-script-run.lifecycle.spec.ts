import { describe, expect, test } from 'bun:test';
import { harness, request } from './board-script-run.fixture.ts';

describe('BoardScriptRunService lifecycle', () => {
  test('deduplicates the same step inside one scheduled batch', async () => {
    const h = harness();
    const slow = request({ command: 'sleep 0.05; printf \'%s\' \'{"verdict":"valid"}\'' });
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [slow, slow],
      sourceToken: 'batch-1',
    });
    await h.service.drain();
    expect(h.runs.rows.size).toBe(1);
  });

  test('cancelForIssue aborts the running gate and settles it cancelled with the reason', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [request({ command: 'sleep 5; printf \'%s\' \'{"verdict":"valid"}\'' })],
      sourceToken: 'cancel-1',
    });
    await h.service.cancelForIssue('org-1', 'issue-1', {
      phase: 'gate',
      reason: 'card moved from n2 to done',
    });
    const run = [...h.runs.rows.values()][0];
    expect(run?.status).toBe('cancelled');
    expect(run?.outcome).toBe('cancelled');
    expect(run?.summary).toBe('script cancelled: card moved from n2 to done');
    expect(h.settled).toHaveLength(1);
    expect(h.comments[0]?.body).toContain('cancelled');
  });

  test('cancelForIssue with discard marks the cancelled run handled', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [request({ command: `sleep 5; printf '%s' '{"verdict":"valid"}'` })],
      sourceToken: 'cancel-3',
    });
    await h.service.cancelForIssue('org-1', 'issue-1', {
      phase: 'gate',
      reason: 'card moved from n2 to done',
      discard: true,
    });
    const run = [...h.runs.rows.values()][0];
    expect(run?.status).toBe('cancelled');
    expect(run?.handledAt).not.toBeNull();
  });

  test('an archived card cancels active scripts with the archive reason', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [request({ command: `sleep 5; printf '%s' '{"verdict":"valid"}'` })],
      sourceToken: 'cancel-4',
    });
    h.issue.archivedAt = '2026-01-02T00:00:00.000Z';
    await h.service.cancelForIssue('org-1', 'issue-1', {
      reason: 'issue archived',
      discard: true,
    });
    const run = [...h.runs.rows.values()][0];
    expect(run?.status).toBe('cancelled');
    expect(run?.summary).toBe('script cancelled: issue archived');
    expect(run?.handledAt).not.toBeNull();
  });

  test('schedule skips a card archived or moved before the run is inserted', async () => {
    const archived = harness();
    archived.issue.archivedAt = '2026-01-02T00:00:00.000Z';
    const first = await archived.service.schedule({
      orgId: 'org-1',
      issue: archived.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [request({})],
      sourceToken: 'skip-1',
    });
    expect(first).toEqual([]);
    expect(archived.runs.rows.size).toBe(0);

    const moved = harness();
    const staleIssue = { ...moved.issue };
    moved.issue.statusKey = 'done';
    const second = await moved.service.schedule({
      orgId: 'org-1',
      issue: staleIssue,
      board: { id: 'board-1', name: 'Board' },
      requests: [request({})],
      sourceToken: 'skip-2',
    });
    expect(second).toEqual([]);
    expect(moved.runs.rows.size).toBe(0);
  });

  test('cancelForIssue leaves runs of other phases alone', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [
        request({ command: 'sleep 0.1; printf \'%s\' \'{"verdict":"valid"}\'' }, ['valid'], {
          phase: 'effect',
        }),
      ],
      sourceToken: 'cancel-2',
    });
    await h.service.cancelForIssue('org-1', 'issue-1', { phase: 'gate' });
    await h.service.drain();
    const run = [...h.runs.rows.values()][0];
    expect(run?.status).toBe('completed');
  });

  test('gateBlockReason covers running, awaiting branch, failed and allowed gates', async () => {
    const h = harness();
    const base = {
      orgId: 'org-1',
      boardId: 'board-1',
      issueId: 'issue-1',
      ruleId: 'rule-1',
      command: 'true',
      script: { command: 'true', shell: 'bash' as const, timeoutS: 5 },
      phase: 'gate' as const,
      comment: 'always' as const,
      verdicts: ['valid'],
      requestedStatus: 'n2',
      idempotencyKey: 'key',
      createdAt: '2026-01-02T00:00:00.000Z',
      startedAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    };
    await h.runs.insert({ ...base, id: 'running', step: 'running' });
    expect(await h.service.gateBlockReason('org-1', h.issue)).toContain('still running');

    const settled = await h.runs.settle('org-1', 'running', {
      outcome: 'completed',
      verdict: 'valid',
      exitCode: 0,
      durationMs: 1,
      summary: 'ok',
      diagnostics: null,
      stdoutTail: null,
      stderrTail: null,
      cwd: '/tmp',
      settledAt: '2026-01-02T00:00:01.000Z',
      updatedAt: '2026-01-02T00:00:01.000Z',
    });
    expect(settled?.handledAt).toBeNull();
    const issue = h.issue;
    // A newer row becomes the latest gate.
    await h.runs.insert({
      ...base,
      id: 'awaiting',
      step: 'awaiting',
      createdAt: '2026-01-02T00:00:02.000Z',
    });
    await h.runs.settle('org-1', 'awaiting', {
      outcome: 'completed',
      verdict: 'valid',
      exitCode: 0,
      durationMs: 1,
      summary: 'ok',
      diagnostics: null,
      stdoutTail: null,
      stderrTail: null,
      cwd: '/tmp',
      settledAt: '2026-01-02T00:00:03.000Z',
      updatedAt: '2026-01-02T00:00:03.000Z',
    });
    expect(await h.service.gateBlockReason('org-1', issue)).toContain(
      'awaiting its script_settled branch',
    );
    await h.runs.markHandled('org-1', 'awaiting', '2026-01-02T00:00:04.000Z');
    expect(await h.service.gateBlockReason('org-1', issue)).toBeNull();

    await h.runs.insert({
      ...base,
      id: 'failed',
      step: 'failed',
      createdAt: '2026-01-02T00:00:05.000Z',
    });
    await h.runs.settle('org-1', 'failed', {
      outcome: 'failed',
      verdict: null,
      exitCode: 1,
      durationMs: 1,
      summary: 'exit 1',
      diagnostics: null,
      stdoutTail: null,
      stderrTail: null,
      cwd: '/tmp',
      settledAt: '2026-01-02T00:00:06.000Z',
      updatedAt: '2026-01-02T00:00:06.000Z',
    });
    await h.runs.markHandled('org-1', 'failed', '2026-01-02T00:00:07.000Z');
    expect(await h.service.gateBlockReason('org-1', issue)).toContain(
      'no matching script_settled branch',
    );

    await h.runs.setMatchedRule('org-1', 'failed', 'branch-1', '2026-01-02T00:00:08.000Z');
    expect(await h.service.gateBlockReason('org-1', issue)).toBeNull();
  });

  test('onModuleDestroy cancels active scripts without emitting live bus events', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [request({ command: 'sleep 5; printf \'%s\' \'{"verdict":"valid"}\'' })],
      sourceToken: 'shutdown-1',
    });
    await h.service.onModuleDestroy();
    const run = [...h.runs.rows.values()][0];
    expect(run?.status).toBe('cancelled');
    expect(run?.summary).toBe('script cancelled: server shutdown');
    expect(run?.handledAt).toBeNull();
    expect(h.settled).toHaveLength(0);
  });

  test('recoverInterrupted settles running rows failed, comments and leaves bus to recovery', async () => {
    const h = harness();
    const running = {
      id: 'run-1',
      orgId: 'org-1',
      boardId: 'board-1',
      issueId: 'issue-1',
      ruleId: 'rule-1',
      step: 'validate',
      command: 'true',
      script: { command: 'true', shell: 'bash' as const, timeoutS: 30 },
      phase: 'gate' as const,
      comment: 'always' as const,
      verdicts: ['valid'],
      requestedStatus: 'n2',
      idempotencyKey: 'key',
      createdAt: '2026-01-01T00:00:00.000Z',
      startedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    await h.runs.insert(running);
    const recovered = await h.service.recoverInterrupted('org-1');
    expect(recovered).toHaveLength(1);
    expect(recovered[0]).toMatchObject({
      status: 'failed',
      outcome: 'failed',
      summary: 'script interrupted by a server restart',
      handledAt: null,
    });
    expect(h.comments).toHaveLength(1);
    expect(h.settled).toHaveLength(0);
  });
});
