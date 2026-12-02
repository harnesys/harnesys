import { describe, expect, test } from 'bun:test';
import type { OrgSettings } from '@harnesys/contracts';
import { OrgSettingsSchema } from '@harnesys/contracts';
import type { AutomationAdminPort, McpManagePort } from 'harnesys';
import { SignalStorePort, SignalWakePort } from 'harnesys';
import type { OrgDashboardsDeps } from '../../../application/dashboards/dashboard-tools.holder.ts';
import { LspPort } from '../../../domain/lsp/lsp.port.ts';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { isHostWired, orgPackNames } from '../../../domain/runtime/org-pack-list.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import { SqlitePersistenceProvider } from '../../persistence/sqlite/sqlite-persistence-provider.ts';
import { ModelCatalog } from '../model-catalog.ts';
import type { OrgIssueDeps } from './org-issue.port.ts';
import type { OrgManagerDeps } from './org-manager.port.ts';
import type { OrgSkillsDeps } from './org-skills.pack.port.ts';
import type { OrgSourcesDeps } from './org-sources.pack.port.ts';
import {
  FakeKnowledgeSearch,
  FakeKnowledgeStore,
  FakeSources,
  MemoryAgents,
  MemoryModels,
  MemoryProviders,
  MemoryThreadAgents,
  MemoryThreads,
  memoryDb,
} from './wire-org-packs.fakes.ts';
import { type WireOrgPacksDeps, wireOrgPackNames, wireOrgPacks } from './wire-org-packs.ts';

const BASE_PACKS = ['core', 'files', 'shell', 'web', 'agents'];

class FakeOrgSettings extends OrgSettingsPort {
  get(): OrgSettings {
    return OrgSettingsSchema.parse({});
  }

  set(_orgId: string, patch: Partial<OrgSettings>): OrgSettings {
    return OrgSettingsSchema.parse(patch);
  }
}

function fullDeps(): WireOrgPacksDeps {
  const sources = new FakeSources();
  const providers = new MemoryProviders();
  const models = new MemoryModels();
  return {
    orgId: 'org-1',
    agents: new MemoryAgents(),
    providers,
    models,
    catalog: new ModelCatalog('org-1', providers, models),
    threads: new MemoryThreads(),
    threadAgents: new MemoryThreadAgents(),
    orgSettings: new FakeOrgSettings(),
    issues: {} as OrgIssueDeps,
    manager: {} as OrgManagerDeps,
    skills: {} as OrgSkillsDeps,
    sourcesPack: {} as OrgSourcesDeps,
    signals: {
      store: new (class extends SignalStorePort {
        async recordFire(): Promise<void> {}
        async isFired(): Promise<boolean> {
          return false;
        }
      })(),
      wake: new (class extends SignalWakePort {
        wake(): Promise<number> {
          return Promise.resolve(0);
        }
      })(),
    },
    mcpManage: {} as McpManagePort,
    automations: {} as AutomationAdminPort,
    lsp: {} as LspPort,
    secrets: {} as SecretStorePort,
    layout: {} as HostFsLayoutPort,
    persistence: new SqlitePersistenceProvider({} as HostFsLayoutPort),
    knowledge: { search: new FakeKnowledgeSearch(), store: new FakeKnowledgeStore(), sources },
    sources,
    memoryDb: memoryDb(),
    dashboards: {} as OrgDashboardsDeps,
  };
}

function baseDeps(): WireOrgPacksDeps {
  const providers = new MemoryProviders();
  const models = new MemoryModels();
  return {
    orgId: 'org-1',
    agents: new MemoryAgents(),
    providers,
    models,
    catalog: new ModelCatalog('org-1', providers, models),
  };
}

function packNamesOf(deps: WireOrgPacksDeps): string[] {
  return wireOrgPacks(deps).registrations.map((registration) => registration.pack.name);
}

describe('wireOrgPacks', () => {
  test('full deps register exactly the host-wired pack set', () => {
    expect(packNamesOf(fullDeps())).toEqual(orgPackNames().filter((name) => isHostWired(name)));
  });

  test('the postgres filter omits memory, manager and knowledge packs', () => {
    const names = wireOrgPackNames({
      threads: {} as never,
      threadAgents: {} as never,
      secrets: {} as never,
      persistence: {} as never,
      sources: {} as never,
    });
    expect(names).not.toContain('pin-memory');
    expect(names).not.toContain('semantic-memory');
    expect(names).not.toContain('manager');
    expect(names).not.toContain('knowledge-memory');
  });

  test('minimal deps register only base wired packs without throwing', () => {
    const run = () => wireOrgPacks(baseDeps());
    expect(run).not.toThrow();
    expect(packNamesOf(baseDeps())).toEqual(BASE_PACKS);
  });
});
