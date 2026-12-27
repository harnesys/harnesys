import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import {
  type PersistenceHarness,
  postgresHarness,
  RUN_POSTGRES,
  removeOrgRows,
  sqliteHarness,
  tempHome,
} from '../persistence/org-persistence.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { PermissionRuleStoreAdapter } from './permission-rule-store.adapter.ts';

const HOME = tempHome('permission-rules');

function ruleSuite(createHarness: () => PersistenceHarness): void {
  let harness: PersistenceHarness;
  let adapter: PermissionRuleStoreAdapter;
  const orgIds: string[] = [];

  function org(label: string): string {
    const id = harness.orgId(label);
    orgIds.push(id);
    return id;
  }

  beforeAll(() => {
    harness = createHarness();
    adapter = new PermissionRuleStoreAdapter(harness.provider);
    bindOrgTransactions(new OrgTransactionStore(harness.provider, new RecordingLogger()));
  });

  afterAll(async () => {
    unbindOrgTransactions();
    await removeOrgRows(harness.provider, orgIds);
    await harness.close();
  });

  test('records once per identity key, lists, revokes and reads patterns', async () => {
    const orgId = org('records');
    const first = await adapter.record(orgId, {
      agentId: 'agent-1',
      kind: 'op',
      pattern: 'network',
      effect: 'allow',
      decidedBy: 'web',
    });
    const second = await adapter.record(orgId, {
      agentId: 'agent-1',
      kind: 'op',
      pattern: 'network',
      effect: 'allow',
      decidedBy: 'other',
    });
    expect(second.id).toBe(first.id);
    expect(second.decidedBy).toBe('web');

    await adapter.record(orgId, {
      agentId: 'agent-2',
      kind: 'shell-cmd',
      pattern: 'git *',
      effect: 'allow',
    });
    await adapter.record(orgId, {
      kind: 'shell-cmd',
      pattern: 'rm -rf *',
      effect: 'deny',
    });

    expect(await adapter.hasOperation(orgId, 'agent-1', 'network')).toBe(true);
    expect(await adapter.hasOperation(orgId, 'agent-2', 'network')).toBe(false);

    const patterns = await adapter.shellPatterns(orgId, 'agent-2');
    expect(patterns.allow).toEqual(['git *']);
    expect(patterns.deny).toEqual(['rm -rf *']);

    const agentRules = await adapter.list(orgId, { agentId: 'agent-2' });
    expect(new Set(agentRules.map((rule) => rule.agentId))).toEqual(new Set([null, 'agent-2']));
    const opRules = await adapter.list(orgId, { kind: 'op' });
    expect(opRules.map((rule) => rule.pattern)).toEqual(['network']);

    expect(await adapter.revoke(orgId, second.id)).toBe(true);
    expect(await adapter.revoke(orgId, second.id)).toBe(false);
    expect(await adapter.hasOperation(orgId, 'agent-1', 'network')).toBe(false);
  });

  test('normalizes fs-path rules to an explicit read/edit action', async () => {
    const orgId = org('fs-action');
    const recorded = await adapter.record(orgId, {
      agentId: 'agent-1',
      kind: 'fs-path',
      pattern: '/svc/**',
      effect: 'allow',
    });
    expect(recorded.action).toBe('read');
    const listed = await adapter.list(orgId, { kind: 'fs-path' });
    expect(listed.map((rule) => rule.action)).toEqual(['read']);
  });

  test('keeps one row for concurrent records of the same rule', async () => {
    const orgId = org('race');
    const records = await Promise.all(
      Array.from({ length: 5 }, () =>
        adapter.record(orgId, {
          agentId: 'agent-1',
          kind: 'fs-path',
          pattern: '/srv/**',
          action: 'read',
          effect: 'allow',
        }),
      ),
    );
    expect(new Set(records.map((rule) => rule.id)).size).toBe(1);
    expect(await adapter.list(orgId)).toHaveLength(1);
  });

  test('keeps the same rule isolated between two orgs', async () => {
    const orgA = org('isolation-a');
    const orgB = org('isolation-b');
    const input = {
      kind: 'op' as const,
      pattern: 'network',
      effect: 'allow' as const,
      agentId: 'agent-1',
    };
    const ruleA = await adapter.record(orgA, input);
    const ruleB = await adapter.record(orgB, input);
    expect(ruleA.id).not.toBe(ruleB.id);
    expect(await adapter.list(orgA)).toHaveLength(1);
    expect(await adapter.list(orgB)).toHaveLength(1);
    expect(await adapter.hasOperation(orgA, 'agent-1', 'network')).toBe(true);

    await adapter.revoke(orgA, ruleA.id);
    expect(await adapter.hasOperation(orgA, 'agent-1', 'network')).toBe(false);
    expect(await adapter.hasOperation(orgB, 'agent-1', 'network')).toBe(true);
  });

  test('filters org-wide rules with the null agent scope', async () => {
    const orgId = org('null-scope');
    await adapter.record(orgId, { kind: 'op', pattern: 'global', effect: 'allow' });
    await adapter.record(orgId, {
      agentId: 'agent-1',
      kind: 'op',
      pattern: 'scoped',
      effect: 'allow',
    });
    const scoped = await adapter.list(orgId, { agentId: null });
    expect(scoped.map((rule) => rule.pattern)).toEqual(['global']);
  });
}

describe('PermissionRuleStoreAdapter on SQLite', () => {
  ruleSuite(() => sqliteHarness(HOME));
});

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
describePostgres('PermissionRuleStoreAdapter on Postgres', () => {
  ruleSuite(postgresHarness);
});
