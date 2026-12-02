import { Database } from 'bun:sqlite';
import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import { RuleValidationException } from '../../domain/issue/board.error.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { IssueBoardRepositoryAdapter } from './board-repository.adapter.ts';
import { createTestLayout, insertTestBoard } from './board-repository.test-layout.ts';

let testOrgSeq = 0;

describe('IssueBoardRepositoryAdapter (sqlite)', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-board-repo-'));
  const layout = createTestLayout(home);
  const provider = new SqlitePersistenceProvider(layout);
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const adapter = new IssueBoardRepositoryAdapter(provider, transactions);
  let orgId = '';
  let boardId = '';

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  beforeEach(async () => {
    testOrgSeq += 1;
    orgId = `11111111-1111-4111-8111-${String(testOrgSeq).padStart(12, '0')}`;
    layout.ensureOrgDir(orgId);
    await provider.openOrg(orgId);
  });

  test('saveRule rejects dead status reference, valid rule roundtrips', async () => {
    boardId = await insertTestBoard(
      adapter,
      orgId,
      BOARD_TEMPLATES.simple.statuses.map((status) => ({ ...status })),
    );
    await expect(
      adapter.saveRule(orgId, boardId, {
        trigger: { type: 'status_entered', statusKey: 'ghost' },
        conditions: [],
        guards: [],
        actions: [{ type: 'assign_agent', agentId: crypto.randomUUID() }],
        position: 0,
        enabled: true,
      }),
    ).rejects.toThrow(RuleValidationException);
    const saved = await adapter.saveRule(orgId, boardId, {
      name: 'Deploy watchdog',
      trigger: { type: 'status_entered', statusKey: 'doing' },
      conditions: [],
      guards: [],
      actions: [
        { type: 'assign_agent', agentId: crypto.randomUUID(), executionProfileId: 'local' },
        { type: 'notify_owner', text: 'moved to doing' },
      ],
      position: 0,
      enabled: true,
      createdByUserId: 'user-1',
    });
    const board = await adapter.findById(orgId, boardId);
    expect(board?.rules).toHaveLength(1);
    expect(board?.rules[0]?.trigger).toEqual({ type: 'status_entered', statusKey: 'doing' });
    expect(board?.rules[0]?.actions).toHaveLength(2);
    expect(board?.rules[0]?.createdByUserId).toBe('user-1');
    expect(saved.enabled).toBe(true);
    expect(saved.name).toBe('Deploy watchdog');
    expect(board?.rules[0]?.name).toBe('Deploy watchdog');
    const renamed = await adapter.saveRule(orgId, boardId, {
      id: saved.id,
      name: 'Renamed watchdog',
      trigger: { type: 'status_entered', statusKey: 'doing' },
      conditions: [],
      guards: [],
      actions: [{ type: 'assign_agent', agentId: crypto.randomUUID() }],
      position: 0,
      enabled: true,
    });
    expect(renamed.name).toBe('Renamed watchdog');
    expect((await adapter.findById(orgId, boardId))?.rules[0]?.name).toBe('Renamed watchdog');
  });

  test('ensure creates board tables and issues.status_key column', () => {
    const sqlite = new Database(join(home, 'orgs', orgId, 'org.db'), { readonly: true });
    const tables = sqlite
      .query("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    const names = tables.map((row) => row.name);
    expect(names).toContain('board_statuses');
    expect(names).toContain('board_rules');
    expect(names).not.toContain('issue_board_rules');
    const issueColumns = (
      sqlite.query('PRAGMA table_info(issues)').all() as Array<{ name: string }>
    ).map((row) => row.name);
    expect(issueColumns).toContain('status_key');
    expect(issueColumns).not.toContain('last_fired_status');
    sqlite.close();
  });
});
