import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { PluginInstallRecord, PluginServerDisable } from '../../domain/plugin/plugin.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { SkillsTierCache } from '../skills/skills-tier-cache.ts';
import { PluginRuntimeAdapter } from './plugin-runtime.adapter.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writePluginFixture(dir: string, description: string): void {
  mkdirSync(join(dir, '.claude-plugin'), { recursive: true });
  writeFileSync(
    join(dir, '.claude-plugin', 'plugin.json'),
    JSON.stringify({
      name: 'shared-plugin',
      version: '1.0.0',
      description,
    }),
    'utf8',
  );
}

describe('PluginRuntimeAdapter per-org irCache isolation', () => {
  test('isolates Org A and Org B plugins with identical name@revision and scopes invalidation per org', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-runtime-iso-'));
    dirs.push(home);
    const layout = createLayout(home);

    const pluginDirA = join(layout.pluginsDir('org-a'), 'shared-plugin');
    const pluginDataA = join(layout.pluginsDataDir('org-a'), 'shared-plugin');
    const pluginDirB = join(layout.pluginsDir('org-b'), 'shared-plugin');
    const pluginDataB = join(layout.pluginsDataDir('org-b'), 'shared-plugin');
    mkdirSync(pluginDataA, { recursive: true });
    mkdirSync(pluginDataB, { recursive: true });

    writePluginFixture(pluginDirA, 'org-a-description');
    writePluginFixture(pluginDirB, 'org-b-description');

    const now = new Date().toISOString();
    const byOrg = new Map<string, PluginInstallRecord[]>([
      [
        'org-a',
        [
          {
            orgId: 'org-a',
            name: 'shared-plugin',
            source: 'https://example.com/shared.git',
            revision: 'rev-1',
            path: pluginDirA,
            dataPath: pluginDataA,
            format: 'claude-compat',
            grants: { content: true },
            options: {},
            installedAt: now,
            updatedAt: now,
          },
        ],
      ],
      [
        'org-b',
        [
          {
            orgId: 'org-b',
            name: 'shared-plugin',
            source: 'https://example.com/shared.git',
            revision: 'rev-1',
            path: pluginDirB,
            dataPath: pluginDataB,
            format: 'claude-compat',
            grants: { content: true },
            options: {},
            installedAt: now,
            updatedAt: now,
          },
        ],
      ],
    ]);

    const registry = createFakeRegistry(byOrg);
    const runtime = new PluginRuntimeAdapter(
      registry,
      layout,
      createFakeProviders(),
      createFakeModels(),
      createFakeSecrets(),
      new SkillsTierCache(layout),
    );

    const bundleA = await runtime.bundle('org-a');
    const bundleB = await runtime.bundle('org-b');

    expect(bundleA.entries).toHaveLength(1);
    expect(bundleB.entries).toHaveLength(1);
    expect(bundleA.entries[0]?.ir.identity.description).toBe('org-a-description');
    expect(bundleB.entries[0]?.ir.identity.description).toBe('org-b-description');

    // Mutate both manifests on disk, then invalidate ONLY org-a.
    // org-a must reload its new IR, while org-b's irCache entry must remain untouched.
    writePluginFixture(pluginDirA, 'org-a-updated');
    writePluginFixture(pluginDirB, 'org-b-updated');

    runtime.invalidate('org-a');

    const bundleAAfter = await runtime.bundle('org-a');
    const bundleBAfter = await runtime.bundle('org-b');

    expect(bundleAAfter.entries[0]?.ir.identity.description).toBe('org-a-updated');
    expect(bundleBAfter.entries[0]?.ir.identity.description).toBe('org-b-description');

    // Invalidating org-b now reloads org-b's IR
    runtime.invalidate('org-b');
    const bundleBReloaded = await runtime.bundle('org-b');
    expect(bundleBReloaded.entries[0]?.ir.identity.description).toBe('org-b-updated');

    // clearOrg('org-a') must not clear org-b's irCache
    writePluginFixture(pluginDirB, 'org-b-v3');
    runtime.clearOrg('org-a');
    // Force org-b baseBundle rebuild via skills? No, bundle('org-b') is still cached,
    // so check that clearOrg('org-a') leaves org-b cache intact:
    const bundleBStillCached = await runtime.bundle('org-b');
    expect(bundleBStillCached.entries[0]?.ir.identity.description).toBe('org-b-updated');
  });
});

function createFakeRegistry(byOrg: Map<string, PluginInstallRecord[]>): PluginRegistryPort {
  return Object.assign(Object.create(PluginRegistryPort.prototype) as PluginRegistryPort, {
    list: async (orgId: string) => byOrg.get(orgId) ?? [],
    findByName: async (orgId: string, name: string) =>
      (byOrg.get(orgId) ?? []).find((r) => r.name === name),
    approvals: async () => [],
    listDisabledServers: async (): Promise<PluginServerDisable[]> => [],
  });
}

function createFakeProviders(): LlmProviderPort {
  return Object.assign(Object.create(LlmProviderPort.prototype) as LlmProviderPort, {
    list: async () => [],
  });
}

function createFakeModels(): LlmModelPort {
  return Object.assign(Object.create(LlmModelPort.prototype) as LlmModelPort, {
    list: async () => [],
  });
}

function createFakeSecrets(): SecretStorePort {
  return Object.assign(Object.create(SecretStorePort.prototype) as SecretStorePort, {
    get: async () => null,
  });
}

function createLayout(home: string): HostFsLayoutPort {
  return {
    home: () => home,
    skillsDir: (orgId: string) => join(home, 'orgs', orgId, 'skills'),
    systemSkillsDir: () => join(home, 'skills'),
    hostAgentSkillsDir: () => join(home, '.agents', 'skills'),
    mcpConfigPath: (orgId: string) => join(home, 'orgs', orgId, 'mcp.json'),
    pluginsDir: (orgId: string) => join(home, 'orgs', orgId, 'plugins'),
    pluginsDataDir: (orgId: string) => join(home, 'orgs', orgId, 'plugins-data'),
  } as HostFsLayoutPort;
}
