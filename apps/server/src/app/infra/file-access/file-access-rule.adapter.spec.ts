import { Database } from 'bun:sqlite';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import {
  postgresHarness,
  RUN_POSTGRES,
  removeOrgRows,
} from '../persistence/org-persistence.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { FileAccessRuleAdapter } from './file-access-rule.adapter.ts';

let testOrgSeq = 0;

function createLayout(home: string): HostFsLayoutPort {
  return {
    home: () => home,
    configPath: () => join(home, 'config.json'),
    machinePath: () => join(home, 'machine.json'),
    machineDbPath: () => join(home, 'machine.db'),
    identityDbPath: () => join(home, 'identity.db'),
    marketplacesDir: () => join(home, 'marketplaces'),
    marketplaceInstallPath: (registryId) => join(home, 'marketplaces', registryId),
    orgDir: (orgId) => join(home, 'orgs', orgId),
    orgDbPath: (orgId) => join(home, 'orgs', orgId, 'org.db'),
    orgDataDir: (orgId) => join(home, 'data', 'orgs', orgId),
    orgSourcesDir: (orgId) => join(home, 'data', 'orgs', orgId, 'sources'),
    orgWorkspaceSourcePath: (orgId) => join(home, 'data', 'orgs', orgId, 'sources', 'Workspace'),
    skillsDir: (orgId) => join(home, 'orgs', orgId, 'skills'),
    systemSkillsDir: () => join(home, 'skills'),
    hostAgentSkillsDir: () => join(home, '.agents', 'skills'),
    orgSettingsPath: (orgId) => join(home, 'orgs', orgId, 'settings.json'),
    skillsStagingDir: (orgId) => join(home, 'data', 'orgs', orgId, 'skills-staging'),
    mcpConfigPath: (orgId) => join(home, 'orgs', orgId, 'mcp.json'),
    pluginsDir: (orgId) => join(home, 'orgs', orgId, 'plugins'),
    pluginsDataDir: (orgId) => join(home, 'data', 'orgs', orgId, 'plugins-data'),
    lspConfigPath: (orgId) => join(home, 'orgs', orgId, 'lsp.json'),
    threadDir: (orgId, threadId) => join(home, 'orgs', orgId, 'threads', threadId),
    nodesDir: () => join(home, 'nodes'),
    nodeIdentityPath: (orgId) => join(home, 'nodes', `${orgId}.json`),
    ensureHome: () => undefined,
    ensureMarketplacesDir: () => join(home, 'marketplaces'),
    ensureOrgDir: (orgId) => {
      const dir = join(home, 'orgs', orgId);
      mkdirSync(dir, { recursive: true });
      const sqlite = new Database(join(dir, 'org.db'), { create: true });
      ensureOrgSchema(
        (sql) => {
          sqlite.exec(sql);
        },
        (sql) => sqlite.query(sql).all() as { name: string }[],
      );
      sqlite.close();
    },
    ensureOrgDataDir: () => undefined,
    ensureOrgSourcesDir: (orgId) => join(home, 'data', 'orgs', orgId, 'sources'),
    ensureOrgWorkspaceSource: (orgId) => join(home, 'data', 'orgs', orgId, 'sources', 'Workspace'),
    ensureSkillsDir: (orgId) => join(home, 'orgs', orgId, 'skills'),
    ensurePluginsDir: (orgId) => join(home, 'orgs', orgId, 'plugins'),
    ensureThreadDir: (orgId, threadId) => join(home, 'orgs', orgId, 'threads', threadId),
    ensureNodesDir: () => undefined,
    runDir: () => join(home, 'run'),
    ensureRunDir: () => join(home, 'run'),
    removeOrgDir: () => undefined,
    removeOrgDataDir: () => undefined,
  } as HostFsLayoutPort;
}

describe('FileAccessRuleAdapter', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-file-rules-'));
  const layout = createLayout(home);
  const provider = new SqlitePersistenceProvider(layout);
  const adapter = new FileAccessRuleAdapter(provider);
  let orgId = '';
  const agentId = '33333333-3333-4333-8333-00000000000a';
  const otherAgentId = '33333333-3333-4333-8333-00000000000b';
  const hostId = '22222222-2222-4222-8222-00000000000a';

  beforeAll(() => {
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
  });

  afterAll(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  beforeEach(() => {
    testOrgSeq += 1;
    orgId = `11111111-1111-4111-8111-${String(testOrgSeq).padStart(12, '0')}`;
    layout.ensureOrgDir(orgId);
  });

  test('insert, list, listForAgent and remove roundtrip', async () => {
    const agentRule = await adapter.insert({
      orgId,
      agentId,
      hostId,
      pathPattern: '/Users/mike/project/**',
      action: 'edit',
      effect: 'allow',
    });
    const orgRule = await adapter.insert({
      orgId,
      agentId: null,
      hostId: null,
      pathPattern: '/Users/mike/media/**',
      action: 'read',
      effect: 'deny',
    });
    const otherAgentRule = await adapter.insert({
      orgId,
      agentId: otherAgentId,
      hostId: null,
      pathPattern: '/Users/mike/other/**',
      action: 'read',
      effect: 'allow',
    });

    expect((await adapter.list(orgId)).map((rule) => rule.id)).toEqual(
      expect.arrayContaining([agentRule.id, orgRule.id]),
    );

    for (const rule of [agentRule, orgRule]) {
      expect(rule.orgId).toBe(orgId);
      expect(rule.createdAt).toBe(rule.updatedAt);
    }
    expect(agentRule.agentId).toBe(agentId);
    expect(orgRule.agentId).toBeNull();

    const forAgent = await adapter.listForAgent(orgId, agentId);
    expect(forAgent.map((rule) => rule.id).sort()).toEqual([agentRule.id, orgRule.id].sort());

    await adapter.remove(orgId, agentRule.id);
    expect((await adapter.list(orgId)).map((rule) => rule.id).sort()).toEqual(
      [orgRule.id, otherAgentRule.id].sort(),
    );
    await expect(adapter.remove(orgId, agentRule.id)).rejects.toThrow();
  });

  test('listForAgent includes rules inherited from ancestor agents', async () => {
    const parentId = '33333333-3333-4333-8333-00000000000c';
    const childId = '33333333-3333-4333-8333-00000000000d';
    const session = await provider.openOrg(orgId);
    const now = new Date().toISOString();
    for (const [id, parent] of [
      [parentId, null],
      [childId, parentId],
    ] as const) {
      await session.kysely
        .insertInto('agents')
        .values({
          id,
          org_id: orgId,
          name: `agent-${id}`,
          role: 'coder',
          instructions: '',
          parent_id: parent,
          created_at: now,
          updated_at: now,
        })
        .execute();
    }
    const parentRule = await adapter.insert({
      orgId,
      agentId: parentId,
      hostId,
      pathPattern: '/Users/mike/parent/**',
      action: 'read',
      effect: 'allow',
    });
    const globalRule = await adapter.insert({
      orgId,
      agentId: null,
      hostId,
      pathPattern: '/Users/mike/global/**',
      action: 'read',
      effect: 'allow',
    });

    const rules = await adapter.listForAgent(orgId, childId);
    expect(rules.map((rule) => rule.id).sort()).toEqual([parentRule.id, globalRule.id].sort());
  });

  test('inserting the same rule twice is idempotent and returns the existing row', async () => {
    const rule = {
      orgId,
      agentId,
      hostId,
      pathPattern: '/Users/mike/project/**',
      action: 'read' as const,
      effect: 'allow' as const,
    };
    const first = await adapter.insert(rule);
    const second = await adapter.insert(rule);

    expect(second.id).toBe(first.id);
    expect(second).toEqual(first);
    expect(await adapter.list(orgId)).toHaveLength(1);
  });
});

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
describePostgres('FileAccessRuleAdapter on Postgres', () => {
  const harness = postgresHarness();
  const adapter = new FileAccessRuleAdapter(harness.provider);
  const orgIds: string[] = [];

  function org(label: string): string {
    const id = harness.orgId(label);
    orgIds.push(id);
    return id;
  }

  beforeAll(() => {
    bindOrgTransactions(new OrgTransactionStore(harness.provider, new RecordingLogger()));
  });

  afterAll(async () => {
    unbindOrgTransactions();
    await removeOrgRows(harness.provider, orgIds);
    await harness.close();
  });

  test('inserts, lists for an agent, and removes', async () => {
    const orgId = org('file-rules');
    const agentRule = await adapter.insert({
      orgId,
      agentId: 'agent-1',
      hostId: 'host-1',
      pathPattern: '/srv/agent/**',
      action: 'edit',
      effect: 'allow',
    });
    const orgRule = await adapter.insert({
      orgId,
      agentId: null,
      hostId: null,
      pathPattern: '/srv/shared/**',
      action: 'read',
      effect: 'deny',
    });
    expect((await adapter.listForAgent(orgId, 'agent-1')).map((rule) => rule.id).sort()).toEqual(
      [agentRule.id, orgRule.id].sort(),
    );
    await adapter.remove(orgId, agentRule.id);
    expect((await adapter.list(orgId)).map((rule) => rule.id)).toEqual([orgRule.id]);
    await expect(adapter.remove(orgId, agentRule.id)).rejects.toThrow();
  });

  test('upserts a duplicate rule identity without a conflict error', async () => {
    const orgId = org('file-rules-duplicate');
    const rule = {
      orgId,
      agentId: 'agent-1',
      hostId: 'host-1',
      pathPattern: '/srv/agent/**',
      action: 'read' as const,
      effect: 'allow' as const,
    };
    const first = await adapter.insert(rule);
    const second = await adapter.insert(rule);
    expect(second.id).toBe(first.id);
    expect(await adapter.list(orgId)).toHaveLength(1);
  });

  test('keeps the same rule id isolated between two orgs', async () => {
    const orgA = org('file-isolation-a');
    const orgB = org('file-isolation-b');
    const rule = {
      agentId: 'agent-1',
      hostId: 'host-1',
      pathPattern: '/srv/shared/**',
      action: 'read' as const,
      effect: 'allow' as const,
    };
    await adapter.insert({ ...rule, orgId: orgA });
    await adapter.insert({ ...rule, orgId: orgB });
    expect(await adapter.list(orgA)).toHaveLength(1);
    expect(await adapter.list(orgB)).toHaveLength(1);
  });
});
