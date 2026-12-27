import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { MemoryScopeId } from 'harnesys';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import type { SqliteOrgSession } from '../../persistence/persistence-provider.ts';
import { sessionProvider } from '../../persistence/sqlite/persistence-session.fixture.ts';
import {
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../../persistence/transaction/org-transaction.fixture.ts';
import { OrgPinPort } from './org-pin.port.ts';

const SCOPE: MemoryScopeId = {
  orgId: 'org-1',
  agentName: 'agent-1',
  threadId: 'thread-1',
};

const OLDER_STAMP = '2026-01-01T00:00:00.000Z';
const NEWER_STAMP = '2026-01-02T00:00:00.000Z';

async function setUpdatedAt(
  session: SqliteOrgSession,
  key: string,
  updatedAt: string,
): Promise<void> {
  await session.kysely
    .updateTable('memory_pins')
    .set({ updated_at: updatedAt })
    .where('key', '=', key)
    .execute();
}

describe('OrgPinPort', () => {
  let harness: OrgTransactionHarness;
  let session: SqliteOrgSession;
  let port: OrgPinPort;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([SCOPE.orgId, 'org-2']);
    bindOrgTransactions(harness.store);
    session = harness.sessionOf(SCOPE.orgId);
    port = new OrgPinPort(sessionProvider(harness.sessions));
  });

  afterEach(() => {
    unbindOrgTransactions();
    harness.dispose();
  });

  test('upsert list remove roundtrip', async () => {
    const saved = await port.upsert(SCOPE, {
      key: 'rule',
      text: 'always run tests',
      source: 'agent',
    });
    expect(saved.key).toBe('rule');
    expect(saved.text).toBe('always run tests');
    expect(saved.source).toBe('agent');
    expect(saved.updatedAt).not.toBe('');
    await expect(port.list(SCOPE)).resolves.toEqual([saved]);
    await port.remove(SCOPE, 'rule');
    await expect(port.list(SCOPE)).resolves.toEqual([]);
  });

  test('upsert with the same key updates the pin in place', async () => {
    await port.upsert(SCOPE, { key: 'rule', text: 'first', source: 'agent' });
    const saved = await port.upsert(SCOPE, { key: 'rule', text: 'second', source: 'human' });
    expect(saved.text).toBe('second');
    expect(saved.source).toBe('human');
    await expect(port.list(SCOPE)).resolves.toEqual([saved]);
  });

  test('list is scoped to org and agent', async () => {
    await port.upsert(SCOPE, { key: 'rule', text: 'mine', source: 'agent' });
    await port.upsert(
      { orgId: 'org-2', agentName: 'agent-1' },
      { key: 'rule', text: 'other org', source: 'agent' },
    );
    await port.upsert(
      { orgId: 'org-1', agentName: 'agent-2' },
      { key: 'rule', text: 'other agent', source: 'agent' },
    );
    const pins = await port.list(SCOPE);
    expect(pins.map((pin) => pin.text)).toEqual(['mine']);
  });

  test('remove ignores unknown keys', async () => {
    await port.remove(SCOPE, 'ghost');
    await expect(port.list(SCOPE)).resolves.toEqual([]);
  });

  test('projectForWindow stops at maxItems', async () => {
    await port.upsert(SCOPE, { key: 'a', text: 'alpha rule', source: 'agent' });
    await port.upsert(SCOPE, { key: 'b', text: 'beta rule', source: 'agent' });
    await setUpdatedAt(session, 'a', OLDER_STAMP);
    await setUpdatedAt(session, 'b', NEWER_STAMP);
    await expect(port.projectForWindow(SCOPE, 1000, { maxItems: 1 })).resolves.toBe('beta rule');
  });

  test('projectForWindow fits pins into the token budget', async () => {
    await port.upsert(SCOPE, { key: 'a', text: 'alpha rule', source: 'agent' });
    await port.upsert(SCOPE, { key: 'b', text: 'beta rule', source: 'agent' });
    await setUpdatedAt(session, 'a', OLDER_STAMP);
    await setUpdatedAt(session, 'b', NEWER_STAMP);
    await expect(port.projectForWindow(SCOPE, 1000)).resolves.toBe('beta rule\nalpha rule');
    await expect(port.projectForWindow(SCOPE, 3)).resolves.toBe('beta rule');
    await expect(port.projectForWindow(SCOPE, 0)).resolves.toBe('');
  });

  test('list breaks updatedAt ties by key ascending', async () => {
    await port.upsert(SCOPE, { key: 'b', text: 'beta rule', source: 'agent' });
    await port.upsert(SCOPE, { key: 'a', text: 'alpha rule', source: 'agent' });
    await setUpdatedAt(session, 'a', OLDER_STAMP);
    await setUpdatedAt(session, 'b', OLDER_STAMP);
    const pins = await port.list(SCOPE);
    expect(pins.map((pin) => pin.key)).toEqual(['a', 'b']);
  });
});
