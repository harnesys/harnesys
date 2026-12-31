import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import {
  PromptConflictException,
  PromptNotFoundException,
} from '../../domain/prompts/prompt.error.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { OrgPromptsAdapter } from './org-prompts.adapter.ts';

describe('OrgPromptsAdapter', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-prompts-adapter-'));
  const provider = new SqlitePersistenceProvider(createTestLayout(home));
  let orgId = '';

  beforeAll(() => {
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
  });

  afterAll(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  beforeEach(() => {
    orgId = crypto.randomUUID();
  });

  test('creates, lists, updates and deletes prompts with scope', async () => {
    const adapter = new OrgPromptsAdapter(provider);
    const now = new Date().toISOString();
    const created = await adapter.insert({
      orgId,
      id: 'p1',
      name: 'review',
      description: 'Review this change',
      scope: { kind: 'agents', agentIds: ['agent-1'] },
      skills: ['review', 'translate'],
      createdAt: now,
      updatedAt: now,
    });
    expect(created.scope).toEqual({ kind: 'agents', agentIds: ['agent-1'] });
    expect(created.skills).toEqual(['review', 'translate']);
    expect((await adapter.list(orgId)).map((item) => item.name)).toEqual(['review']);

    const updated = await adapter.update(orgId, 'p1', {
      name: 'review-2',
      description: 'Updated prompt',
      scope: { kind: 'org' },
      skills: ['review'],
      updatedAt: new Date().toISOString(),
    });
    expect(updated.name).toBe('review-2');
    expect(updated.scope).toEqual({ kind: 'org' });
    expect(updated.description).toBe('Updated prompt');
    expect(updated.skills).toEqual(['review']);

    await adapter.delete(orgId, 'p1');
    expect(await adapter.list(orgId)).toEqual([]);
    await expect(adapter.delete(orgId, 'p1')).rejects.toThrow(PromptNotFoundException);
  });

  test('rejects duplicate prompt names in the same org', async () => {
    const adapter = new OrgPromptsAdapter(provider);
    const now = new Date().toISOString();
    const record = {
      orgId,
      id: 'p1',
      name: 'review',
      description: 'Review this change',
      scope: { kind: 'org' as const },
      skills: [],
      createdAt: now,
      updatedAt: now,
    };
    await adapter.insert(record);
    await expect(adapter.insert({ ...record, id: 'p2' })).rejects.toThrow(PromptConflictException);
  });
});
