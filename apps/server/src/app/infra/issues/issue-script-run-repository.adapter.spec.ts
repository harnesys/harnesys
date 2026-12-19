import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TriggerScript } from '@harnesys/contracts';
import type { IssueScriptRun, IssueScriptRunInsert } from '../../domain/issue/issue-script-run.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createTestLayout } from './board-repository.test-layout.ts';
import { IssueScriptRunRepositoryAdapter } from './issue-script-run-repository.adapter.ts';

const ORG_ID = 'org-1';
const BOARD_ID = 'board-1';
const ISSUE_ID = 'issue-1';
const SCRIPT: TriggerScript = { command: 'echo ok', shell: 'bash', timeoutS: 30 };

function input(id: string, overrides: Partial<IssueScriptRunInsert> = {}): IssueScriptRunInsert {
  const createdAt = '2026-01-01T00:00:00.000Z';
  return {
    id,
    orgId: ORG_ID,
    boardId: BOARD_ID,
    issueId: ISSUE_ID,
    ruleId: 'rule-1',
    step: `step-${id}`,
    command: SCRIPT.command,
    script: SCRIPT,
    phase: 'gate',
    comment: 'always',
    verdicts: ['pass', 'fail'],
    requestedStatus: 'todo',
    idempotencyKey: `key-${id}`,
    createdAt,
    startedAt: createdAt,
    updatedAt: createdAt,
    ...overrides,
  };
}

describe('IssueScriptRunRepositoryAdapter', () => {
  let home: string;
  let provider: SqlitePersistenceProvider;
  let runs: IssueScriptRunRepositoryAdapter;

  beforeEach(async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-issue-script-runs-'));
    const layout = createTestLayout(home);
    layout.ensureOrgDir(ORG_ID);
    provider = new SqlitePersistenceProvider(layout);
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
    await provider.openOrg(ORG_ID);
    runs = new IssueScriptRunRepositoryAdapter(provider);
  });

  afterEach(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  test('inserts, serializes and reads a running script run', async () => {
    const inserted = await runs.insert(input('run-1'));
    expect(inserted).toMatchObject({
      id: 'run-1',
      orgId: ORG_ID,
      boardId: BOARD_ID,
      issueId: ISSUE_ID,
      ruleId: 'rule-1',
      step: 'step-run-1',
      command: 'echo ok',
      script: SCRIPT,
      phase: 'gate',
      comment: 'always',
      verdicts: ['pass', 'fail'],
      requestedStatus: 'todo',
      status: 'running',
      outcome: null,
      verdict: null,
      exitCode: null,
      durationMs: null,
      summary: null,
      diagnostics: null,
      stdoutTail: null,
      stderrTail: null,
      cwd: null,
      matchedRuleId: null,
      handledAt: null,
      idempotencyKey: 'key-run-1',
      settledAt: null,
    });
    expect(await runs.findById(ORG_ID, 'run-1')).toEqual(inserted);
    expect(await runs.findById('org-2', 'run-1')).toBeUndefined();

    const session = await provider.openOrg(ORG_ID);
    const row = await session.kysely
      .selectFrom('issue_script_runs')
      .selectAll()
      .where('org_id', '=', ORG_ID)
      .where('id', '=', 'run-1')
      .executeTakeFirstOrThrow();
    expect(row.script_json).toBe(JSON.stringify(SCRIPT));
    expect(row.verdicts_json).toBe(JSON.stringify(['pass', 'fail']));
    expect(row.diagnostics_json).toBeNull();

    await expect(runs.insert(input('run-2', { idempotencyKey: 'key-run-1' }))).rejects.toThrow();
  });

  test('listByIssue returns newest first with id tie-break, default limit 20 and active only running', async () => {
    for (let index = 0; index < 25; index += 1) {
      const stamp = `2026-01-01T00:00:${String(index).padStart(2, '0')}.000Z`;
      await runs.insert(
        input(`run-${String(index).padStart(2, '0')}`, {
          createdAt: stamp,
          updatedAt: stamp,
        }),
      );
    }
    await runs.insert(
      input('tie-a', {
        createdAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      }),
    );
    await runs.insert(
      input('tie-b', {
        createdAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      }),
    );

    const defaultPage = await runs.listByIssue(ORG_ID, ISSUE_ID);
    expect(defaultPage).toHaveLength(20);
    expect(defaultPage.slice(0, 2).map((run) => run.id)).toEqual(['tie-b', 'tie-a']);
    expect(defaultPage[2]?.id).toBe('run-24');

    const limited = await runs.listByIssue(ORG_ID, ISSUE_ID, 3);
    expect(limited.map((run) => run.id)).toEqual(['tie-b', 'tie-a', 'run-24']);
    expect(await runs.listByIssue(ORG_ID, 'other-issue')).toEqual([]);

    await runs.settle(ORG_ID, 'tie-b', {
      outcome: 'completed',
      verdict: 'pass',
      exitCode: 0,
      durationMs: 12,
      summary: 'ok',
      diagnostics: { nested: true },
      stdoutTail: 'out',
      stderrTail: null,
      cwd: '/tmp/work',
      settledAt: '2026-01-02T00:00:01.000Z',
      updatedAt: '2026-01-02T00:00:01.000Z',
    });
    await runs.insert(input('other-issue-run', { issueId: 'other-issue' }));

    const active = await runs.listActive(ORG_ID, ISSUE_ID);
    expect(active.map((run) => run.id)).not.toContain('tie-b');
    expect(active).toHaveLength(26);
  });

  test('settle updates the row and setMatchedRule updates matched_rule_id', async () => {
    await runs.insert(input('run-1'));
    const settled = await runs.settle(ORG_ID, 'run-1', {
      outcome: 'completed',
      verdict: 'pass',
      exitCode: 0,
      durationMs: 42,
      summary: 'all good',
      diagnostics: { lines: [1, 2] },
      stdoutTail: 'stdout',
      stderrTail: 'stderr',
      cwd: '/workspace',
      settledAt: '2026-01-01T00:01:00.000Z',
      updatedAt: '2026-01-01T00:01:00.000Z',
    });
    expect(settled).toMatchObject({
      id: 'run-1',
      status: 'completed',
      outcome: 'completed',
      verdict: 'pass',
      exitCode: 0,
      durationMs: 42,
      summary: 'all good',
      diagnostics: { lines: [1, 2] },
      stdoutTail: 'stdout',
      stderrTail: 'stderr',
      cwd: '/workspace',
      settledAt: '2026-01-01T00:01:00.000Z',
      updatedAt: '2026-01-01T00:01:00.000Z',
    });
    expect(
      await runs.settle(ORG_ID, 'run-1', {
        outcome: 'failed',
        verdict: null,
        exitCode: 1,
        durationMs: 1,
        summary: 'again',
        diagnostics: null,
        stdoutTail: null,
        stderrTail: null,
        cwd: null,
        settledAt: '2026-01-01T00:02:00.000Z',
        updatedAt: '2026-01-01T00:02:00.000Z',
      }),
    ).toBeUndefined();
    expect(
      await runs.settle(ORG_ID, 'missing', {
        outcome: 'failed',
        verdict: null,
        exitCode: null,
        durationMs: null,
        summary: null,
        diagnostics: null,
        stdoutTail: null,
        stderrTail: null,
        cwd: null,
        settledAt: '2026-01-01T00:02:00.000Z',
        updatedAt: '2026-01-01T00:02:00.000Z',
      }),
    ).toBeUndefined();

    await runs.setMatchedRule(ORG_ID, 'run-1', 'rule-2', '2026-01-01T00:03:00.000Z');
    const updated = await runs.findById(ORG_ID, 'run-1');
    expect(updated?.matchedRuleId).toBe('rule-2');
    expect(updated?.updatedAt).toBe('2026-01-01T00:03:00.000Z');
    await runs.setMatchedRule(ORG_ID, 'run-1', null, '2026-01-01T00:04:00.000Z');
    expect((await runs.findById(ORG_ID, 'run-1'))?.matchedRuleId).toBeNull();
  });

  test('lists running and unhandled rows, finds the latest gate and marks handled', async () => {
    await runs.insert(input('run-a', { createdAt: '2026-01-01T00:00:01.000Z' }));
    await runs.insert(
      input('run-b', {
        createdAt: '2026-01-01T00:00:03.000Z',
        phase: 'effect',
        step: 'notify',
      }),
    );
    await runs.insert(
      input('run-c', {
        createdAt: '2026-01-01T00:00:05.000Z',
        idempotencyKey: 'key-c',
        step: 'other',
      }),
    );
    await runs.insert(input('other-org', { orgId: 'org-2', idempotencyKey: 'key-o' }));
    await expect(
      runs.insert(input('duplicate-active', { idempotencyKey: 'key-d', step: 'step-run-a' })),
    ).rejects.toThrow();

    const running = await runs.listRunning(ORG_ID);
    expect(running.map((run) => run.id).sort()).toEqual(['run-a', 'run-b', 'run-c']);

    const patch = {
      outcome: 'completed' as const,
      verdict: null,
      exitCode: 0,
      durationMs: 1,
      summary: 'done',
      diagnostics: null,
      stdoutTail: null,
      stderrTail: null,
      cwd: null,
      settledAt: '2026-01-01T00:00:30.000Z',
      updatedAt: '2026-01-01T00:00:30.000Z',
    };
    await runs.settle(ORG_ID, 'run-c', patch);
    expect((await runs.listUnhandled(ORG_ID)).map((run) => run.id)).toEqual(['run-c']);
    await runs.markHandled(ORG_ID, 'run-c', '2026-01-01T00:00:31.000Z');
    expect(await runs.listUnhandled(ORG_ID)).toEqual([]);
    expect((await runs.findById(ORG_ID, 'run-c'))?.handledAt).toBe('2026-01-01T00:00:31.000Z');
    await runs.settle(ORG_ID, 'run-b', { ...patch, settledAt: patch.settledAt });
    expect((await runs.listUnhandled(ORG_ID)).map((run) => run.id)).toEqual(['run-b']);

    const gate = await runs.latestGate(ORG_ID, ISSUE_ID, '2026-01-01T00:00:00.000Z');
    expect(gate?.id).toBe('run-c');
    expect(gate?.handledAt).toBe('2026-01-01T00:00:31.000Z');
    expect(await runs.latestGate(ORG_ID, ISSUE_ID, '2026-01-01T00:01:00.000Z')).toBeUndefined();
    expect((await runs.findById('org-2', 'other-org'))?.status).toBe('running');
  });

  test('parses malformed stored json defensively', async () => {
    const session = await provider.openOrg(ORG_ID);
    await session.kysely
      .insertInto('issue_script_runs')
      .values({
        id: 'broken',
        org_id: ORG_ID,
        board_id: BOARD_ID,
        issue_id: ISSUE_ID,
        rule_id: null,
        step: 'broken',
        command: 'echo fallback',
        script_json: '{not json',
        phase: 'unknown',
        comment: 'unknown',
        verdicts_json: 'not-an-array',
        requested_status: 'todo',
        status: 'unknown',
        outcome: 'still-unknown',
        verdict: null,
        exit_code: null,
        duration_ms: null,
        summary: null,
        diagnostics_json: '{bad',
        stdout_tail: null,
        stderr_tail: null,
        cwd: null,
        matched_rule_id: null,
        handled_at: null,
        idempotency_key: 'key-broken',
        created_at: '2026-01-01T00:00:00.000Z',
        started_at: null,
        settled_at: null,
        updated_at: '2026-01-01T00:00:00.000Z',
      })
      .execute();

    const run = (await runs.findById(ORG_ID, 'broken')) as IssueScriptRun;
    expect(run.script).toEqual({ command: 'echo fallback', shell: 'bash', timeoutS: 30 });
    expect(run.verdicts).toEqual([]);
    expect(run.diagnostics).toBeNull();
    expect(run.phase).toBe('gate');
    expect(run.comment).toBe('always');
    expect(run.status).toBe('failed');
    expect(run.outcome).toBeNull();
  });
});
