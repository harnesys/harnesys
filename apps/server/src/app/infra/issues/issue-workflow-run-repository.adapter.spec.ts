import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ActiveIssueWorkflowStepConflict,
  type IssueWorkflowRunInsert,
} from '../../domain/issue/issue-workflow-run.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createTestLayout } from './board-repository.test-layout.ts';
import { IssueWorkflowRunRepositoryAdapter } from './issue-workflow-run-repository.adapter.ts';

const ORG_ID = 'org-1';
const BOARD_ID = 'board-1';
const ISSUE_ID = 'issue-1';
const WORKFLOW_ID = '99999999-9999-4999-8999-999999999999';
const VERSION_ID = '88888888-8888-4888-8888-888888888888';
const RUN_ID = '77777777-7777-4777-8777-777777777777';
const NOW = '2026-01-01T00:00:00.000Z';

function input(
  id: string,
  overrides: Partial<IssueWorkflowRunInsert> = {},
): IssueWorkflowRunInsert {
  return {
    id,
    orgId: ORG_ID,
    boardId: BOARD_ID,
    issueId: ISSUE_ID,
    ruleId: 'rule-1',
    step: `step-${id}`,
    phase: 'gate',
    workflowId: WORKFLOW_ID,
    workflowVersionId: VERSION_ID,
    workflowVersion: 2,
    workflowName: 'Audit',
    runId: `run-${id}`,
    requestedStatus: 'review',
    idempotencyKey: `key-${id}`,
    comment: 'on_failure',
    verdicts: ['pass', 'reject'],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe('IssueWorkflowRunRepositoryAdapter on SQLite', () => {
  let home: string;
  let provider: SqlitePersistenceProvider;
  let runs: IssueWorkflowRunRepositoryAdapter;

  beforeEach(async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-issue-workflow-runs-'));
    const layout = createTestLayout(home);
    layout.ensureOrgDir(ORG_ID);
    provider = new SqlitePersistenceProvider(layout);
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
    await provider.openOrg(ORG_ID);
    runs = new IssueWorkflowRunRepositoryAdapter(provider);
  });

  afterEach(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  test('inserts and reads back all domain fields including snapshot metadata in result_json', async () => {
    const inserted = await runs.insert(input('row-1', { runId: RUN_ID }));
    expect(inserted).toMatchObject({
      id: 'row-1',
      orgId: ORG_ID,
      boardId: BOARD_ID,
      issueId: ISSUE_ID,
      ruleId: 'rule-1',
      step: 'step-row-1',
      phase: 'gate',
      workflowId: WORKFLOW_ID,
      workflowVersionId: VERSION_ID,
      workflowVersion: 2,
      workflowName: 'Audit',
      runId: RUN_ID,
      requestedStatus: 'review',
      status: 'running',
      outcome: null,
      verdict: null,
      result: null,
      error: null,
      matchedRuleId: null,
      handledAt: null,
      idempotencyKey: 'key-row-1',
      comment: 'on_failure',
      verdicts: ['pass', 'reject'],
    });
    expect(await runs.findById(ORG_ID, 'row-1')).toEqual(inserted);
    expect(await runs.findByRunId(ORG_ID, RUN_ID)).toEqual(inserted);
    expect(await runs.findByIdempotencyKey(ORG_ID, 'key-row-1')).toEqual(inserted);
    expect(await runs.findById('other-org', 'row-1')).toBeUndefined();

    const session = await provider.openOrg(ORG_ID);
    const raw = await session.kysely
      .selectFrom('issue_workflow_runs')
      .selectAll()
      .where('id', '=', 'row-1')
      .executeTakeFirstOrThrow();
    expect(raw.workflow_id).toBe(WORKFLOW_ID);
    expect(raw.workflow_version_id).toBe(VERSION_ID);
    expect(raw.status).toBe('running');
    expect(raw.result_json).toContain('__harnesysIssueWorkflowRun');

    // Default metadata leaves result_json null.
    const plain = await runs.insert(
      input('row-plain', {
        step: 'step-plain',
        comment: 'always',
        verdicts: [],
        workflowVersion: null,
        workflowName: null,
        runId: 'run-plain',
        idempotencyKey: 'key-plain',
      }),
    );
    expect(plain.comment).toBe('always');
    expect(plain.verdicts).toEqual([]);
    const plainRaw = await session.kysely
      .selectFrom('issue_workflow_runs')
      .selectAll()
      .where('id', '=', 'row-plain')
      .executeTakeFirstOrThrow();
    expect(plainRaw.result_json).toBeNull();
  });

  test('rejects duplicate idempotency keys and duplicate active steps', async () => {
    await runs.insert(input('row-1', { step: 'audit', idempotencyKey: 'key-1' }));
    await expect(
      runs.insert(input('row-2', { step: 'other', idempotencyKey: 'key-1' })),
    ).rejects.toThrow('idempotency key key-1 already exists');
    await expect(
      runs.insert(input('row-3', { step: 'audit', idempotencyKey: 'key-3' })),
    ).rejects.toBeInstanceOf(ActiveIssueWorkflowStepConflict);

    // Another issue can run the same step concurrently.
    await expect(
      runs.insert(input('row-4', { issueId: 'issue-2', step: 'audit', idempotencyKey: 'key-4' })),
    ).resolves.toMatchObject({ issueId: 'issue-2', step: 'audit' });

    // After settling, the step can run again on the same issue.
    await runs.settle(ORG_ID, 'row-1', {
      outcome: 'failed',
      verdict: null,
      result: null,
      error: 'boom',
      settledAt: NOW,
      updatedAt: NOW,
    });
    await expect(
      runs.insert(input('row-5', { step: 'audit', idempotencyKey: 'key-5' })),
    ).resolves.toMatchObject({ id: 'row-5' });
  });

  test('listByIssue returns newest first with tie-break, default limit 20, filters and latestGate', async () => {
    for (let index = 0; index < 25; index += 1) {
      const stamp = `2026-01-01T00:00:${String(index).padStart(2, '0')}.000Z`;
      await runs.insert(
        input(`run-${String(index).padStart(2, '0')}`, {
          step: `step-${index}`,
          createdAt: stamp,
          updatedAt: stamp,
          idempotencyKey: `key-${index}`,
        }),
      );
    }
    await runs.insert(
      input('tie-a', {
        step: 'tie-a',
        createdAt: '2026-01-02T00:00:00.000Z',
        idempotencyKey: 'tie-a',
      }),
    );
    await runs.insert(
      input('tie-b', {
        step: 'tie-b',
        createdAt: '2026-01-02T00:00:00.000Z',
        idempotencyKey: 'tie-b',
      }),
    );

    const page = await runs.listByIssue(ORG_ID, ISSUE_ID);
    expect(page).toHaveLength(20);
    expect(page.slice(0, 2).map((run) => run.id)).toEqual(['tie-b', 'tie-a']);
    expect(page[2]?.id).toBe('run-24');
    expect((await runs.listByIssue(ORG_ID, ISSUE_ID, 3)).map((run) => run.id)).toEqual([
      'tie-b',
      'tie-a',
      'run-24',
    ]);
    expect(await runs.listByIssue(ORG_ID, 'other-issue')).toEqual([]);
    expect(await runs.listActive(ORG_ID, ISSUE_ID)).toHaveLength(27);
    expect(await runs.listRunning(ORG_ID)).toHaveLength(27);

    await runs.settle(ORG_ID, 'tie-b', {
      outcome: 'completed',
      verdict: 'pass',
      result: { verdict: 'pass' },
      error: null,
      settledAt: NOW,
      updatedAt: NOW,
    });
    expect((await runs.listActive(ORG_ID, ISSUE_ID)).map((run) => run.id)).not.toContain('tie-b');
    const unhandled = await runs.listUnhandled(ORG_ID);
    expect(unhandled.map((run) => run.id)).toEqual(['tie-b']);
    await runs.markHandled(ORG_ID, 'tie-b', NOW);
    expect(await runs.listUnhandled(ORG_ID)).toEqual([]);

    const gate = await runs.latestGate(ORG_ID, ISSUE_ID, NOW, 'review');
    expect(gate?.id).toBe('tie-b');
    expect(await runs.latestGate(ORG_ID, ISSUE_ID, NOW, 'other')).toBeUndefined();
  });

  test('settle updates once and preserves result, verdict, error and snapshot metadata', async () => {
    await runs.insert(input('row-1', { runId: RUN_ID }));
    const settled = await runs.settle(ORG_ID, 'row-1', {
      outcome: 'completed',
      verdict: 'pass',
      result: { verdict: 'pass', summary: 'ok' },
      error: null,
      settledAt: NOW,
      updatedAt: '2026-01-01T00:01:00.000Z',
    });
    expect(settled).toMatchObject({
      id: 'row-1',
      status: 'completed',
      outcome: 'completed',
      verdict: 'pass',
      result: { verdict: 'pass', summary: 'ok' },
      error: null,
      comment: 'on_failure',
      verdicts: ['pass', 'reject'],
      workflowVersion: 2,
      workflowName: 'Audit',
      updatedAt: '2026-01-01T00:01:00.000Z',
    });
    expect(
      await runs.settle(ORG_ID, 'row-1', {
        outcome: 'failed',
        verdict: null,
        result: null,
        error: 'again',
        settledAt: NOW,
        updatedAt: NOW,
      }),
    ).toBeUndefined();
    expect(await runs.findById(ORG_ID, 'row-1')).toEqual(settled);

    await runs.setMatchedRule(ORG_ID, 'row-1', 'rule-2', '2026-01-01T00:02:00.000Z');
    const matched = await runs.findById(ORG_ID, 'row-1');
    expect(matched?.matchedRuleId).toBe('rule-2');
    await runs.markHandled(ORG_ID, 'row-1', '2026-01-01T00:03:00.000Z');
    const handled = await runs.findById(ORG_ID, 'row-1');
    expect(handled?.handledAt).toBe('2026-01-01T00:03:00.000Z');
    await runs.markHandled(ORG_ID, 'row-1', '2026-01-01T00:04:00.000Z');
    expect((await runs.findById(ORG_ID, 'row-1'))?.handledAt).toBe('2026-01-01T00:03:00.000Z');
  });
});
