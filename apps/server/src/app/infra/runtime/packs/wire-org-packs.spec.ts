import { describe, expect, test } from 'bun:test';
import type { OrgSettings, OrgSettingsPatch } from '@harnesys/contracts';
import { OrgSettingsSchema } from '@harnesys/contracts';
import type {
  AutomationAdminPort,
  ContentGuardAdminPort,
  DirectoryPort,
  McpManagePort,
  OrgAdminPort,
  WorkflowsPackPort,
} from 'harnesys';
import type { OrgDashboardsDeps } from '../../../application/dashboards/dashboard-tools.holder.ts';
import type { OrgFeedsToolDeps } from '../../../application/feeds/feed-tools.holder.ts';
import { memoryAgent } from '../../../application/threads/agent.fakes.ts';
import { LspPort } from '../../../domain/lsp/lsp.port.ts';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { isHostWired, orgPackNames } from '../../../domain/runtime/org-pack-list.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import { RecordingLogger } from '../../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../persistence/sqlite/sqlite-persistence-provider.ts';
import { directTransactions } from '../../persistence/transaction/org-transaction.fixture.ts';
import { ModelCatalog } from '../model-catalog.ts';
import { setAgentDeletionService } from './agent-deletion-tools.holder.ts';
import { OrgAgentsCatalogPort } from './org-agents-catalog.port.ts';
import type { OrgIssueDeps } from './org-issue.port.ts';
import type { OrgManagerDeps } from './org-manager.port.ts';
import type { OrgSkillsDeps } from './org-skills.pack.port.ts';
import type { OrgSourcesDeps } from './org-sources.pack.port.ts';
import {
  FakeKnowledgeSearch,
  FakeKnowledgeStore,
  FakeSources,
  MemoryActorStore,
  MemoryAgents,
  MemoryModels,
  MemoryProviders,
  MemoryThreadMembers,
  MemoryThreads,
} from './wire-org-packs.fakes.ts';
import {
  orgPackInputs,
  type WireOrgPacksDeps,
  wireOrgPackNames,
  wireOrgPacks,
} from './wire-org-packs.ts';
import { setWorkflowToolsDeps } from './workflows/org-workflows-pack.holder.ts';

const BASE_PACKS = ['core', 'files', 'shell', 'web', 'agents'];

class FakeOrgSettings extends OrgSettingsPort {
  get(): OrgSettings {
    return OrgSettingsSchema.parse({});
  }

  load(): Promise<OrgSettings> {
    return Promise.resolve(this.get());
  }

  set(_orgId: string, patch: OrgSettingsPatch): Promise<OrgSettings> {
    return Promise.resolve(OrgSettingsSchema.parse(patch));
  }

  evict(): void {}
}

function fullDeps(): WireOrgPacksDeps {
  const sources = new FakeSources();
  const providers = new MemoryProviders();
  const models = new MemoryModels();
  return {
    orgId: 'org-1',
    logger: new RecordingLogger(),
    agents: new MemoryAgents(),
    providers,
    models,
    catalog: new ModelCatalog('org-1', providers, models),
    threads: new MemoryThreads(),
    threadMembers: new MemoryThreadMembers(),
    actors: new MemoryActorStore(),
    orgSettings: new FakeOrgSettings(),
    issues: {} as OrgIssueDeps,
    directory: {} as DirectoryPort,
    orgAdmin: {} as OrgAdminPort,
    manager: {} as OrgManagerDeps,
    skills: {} as OrgSkillsDeps,
    sourcesPack: {} as OrgSourcesDeps,
    mcpManage: {} as McpManagePort,
    automations: {} as AutomationAdminPort,
    contentGuard: {} as ContentGuardAdminPort,
    lsp: {} as LspPort,
    secrets: {} as SecretStorePort,
    layout: {} as HostFsLayoutPort,
    persistence: new SqlitePersistenceProvider({} as HostFsLayoutPort),
    knowledge: { search: new FakeKnowledgeSearch(), store: new FakeKnowledgeStore(), sources },
    sources,
    dashboards: {} as OrgDashboardsDeps,
    feeds: {} as OrgFeedsToolDeps,
    writes: { kind: 'unavailable', reason: 'test snapshot' },
  };
}

function baseDeps(): WireOrgPacksDeps {
  const providers = new MemoryProviders();
  const models = new MemoryModels();
  return {
    orgId: 'org-1',
    logger: new RecordingLogger(),
    agents: new MemoryAgents(),
    providers,
    models,
    catalog: new ModelCatalog('org-1', providers, models),
    writes: { kind: 'unavailable', reason: 'test snapshot' },
  };
}

function packNamesOf(deps: WireOrgPacksDeps): string[] {
  return wireOrgPacks(deps).registrations.map((registration) => registration.pack.name);
}

describe('wireOrgPacks', () => {
  test('full deps register exactly the host-wired pack set', () => {
    setWorkflowToolsDeps({} as WorkflowsPackPort);
    try {
      expect(packNamesOf(fullDeps())).toEqual(orgPackNames().filter((name) => isHostWired(name)));
    } finally {
      setWorkflowToolsDeps(undefined);
    }
  });

  test('orgPackInputs keeps generated source paths when raw source tools are supplied', () => {
    const providers = new MemoryProviders();
    const models = new MemoryModels();
    const inputs = orgPackInputs({
      orgId: 'org-1',
      logger: new RecordingLogger(),
      agents: new MemoryAgents(),
      providers,
      models,
      catalog: new ModelCatalog('org-1', providers, models),
      layout: {} as HostFsLayoutPort,
      sources: new FakeSources(),
      materializations: {} as never,
      worktrees: {} as never,
      sourcesPack: {} as OrgSourcesDeps,
    } as never);
    expect(inputs.sourcesPack?.paths).toBeDefined();
  });

  test('postgres deps register memory packs and omit manager and knowledge packs', () => {
    const names = wireOrgPackNames({
      threads: {} as never,
      threadMembers: {} as never,
      actors: {} as never,
      secrets: {} as never,
      persistence: {} as never,
      sources: {} as never,
    });
    expect(names).toContain('pin-memory');
    expect(names).toContain('semantic-memory');
    expect(names).not.toContain('manager');
    expect(names).not.toContain('knowledge-memory');
  });

  test('minimal deps register only base wired packs without throwing', () => {
    const run = () => wireOrgPacks(baseDeps());
    expect(run).not.toThrow();
    expect(packNamesOf(baseDeps())).toEqual(BASE_PACKS);
  });

  test('org-admin registers only when the admin port is supplied', () => {
    expect(packNamesOf(fullDeps())).toContain('org-admin');
    expect(packNamesOf(baseDeps())).not.toContain('org-admin');
    expect(wireOrgPackNames({ orgAdmin: {} as OrgAdminPort })).toContain('org-admin');
    expect(wireOrgPackNames({})).not.toContain('org-admin');
  });

  test('host agent writes stay usable without the deletion service', async () => {
    setAgentDeletionService(undefined);
    const providers = new MemoryProviders();
    const models = new MemoryModels();
    const agents = new MemoryAgents();
    const actors = new MemoryActorStore();
    const parent = await agents.insert(memoryAgent({ id: 'parent', name: 'Parent' }));
    const deps = {
      orgId: 'org-1',
      agents,
      providers,
      models,
      actors,
      transactions: directTransactions(),
      modes: {} as never,
      agentChangeStore: {} as never,
      approvalRequests: {} as never,
      approvals: {} as never,
      orgAudit: {} as never,
      agentChangeRevert: {} as never,
      agentChangeList: {} as never,
    } as never;

    const inputs = orgPackInputs(deps);
    expect(() => wireOrgPacks(inputs)).not.toThrow();
    const writes = inputs.writes;
    if (writes.kind !== 'local') {
      throw new Error('agent writes must stay local without the deletion service');
    }

    const scope = { orgId: 'org-1', agentId: parent.id, sourceIds: [], threadId: '_' };
    const created = await writes.createAgent(
      {
        name: 'Child',
        role: 'operator',
        instructions: '',
        parentId: parent.id,
        graph: {
          nodes: {
            start: { type: 'core:start' },
            think: {
              type: 'llm:generate',
              prompt: 'main',
              messages: '$state.messages',
              model: { provider: 'p', model: 'm' },
            },
            end: { type: 'core:end' },
          },
          edges: [
            { from: 'start', to: 'think' },
            { from: 'think', to: 'end' },
          ],
          primary: 'think',
        },
      },
      scope,
    );
    expect(await agents.findById('org-1', created.id)).toBeDefined();

    const port = new OrgAgentsCatalogPort({
      orgId: 'org-1',
      agents,
      providers,
      models,
      writes,
    });
    expect((await port.list(scope)).map((row) => row.id)).toContain(created.id);
    expect(await port.remove(scope, created.id)).toEqual({
      error: expect.stringContaining('agent deletion service is not wired'),
    });
  });
});
