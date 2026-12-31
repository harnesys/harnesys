import { Injectable } from '@harnesys/brix';
import type {
  BindDiagnosticSink,
  CursorMcpJson,
  PluginDiagnostic,
  PluginIr,
  SkillRegistry,
} from 'harnesys';
import { CONSOLE_LOGGER, mergePluginMcpFragments } from 'harnesys';
import { loadPluginIrFromDirectory } from 'harnesys/adapters/node';
import { resolveMcpVaultJson } from '../../application/mcp/resolve-mcp-vault-placeholders.ts';
import { applyGrantGating } from '../../application/plugins/plugin-grant-gate.ts';
import {
  pluginUserConfig,
  withStoredSecrets,
} from '../../application/plugins/plugin-user-config.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { PluginInstallRecord } from '../../domain/plugin/plugin.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import type {
  LoadedOrgPlugin,
  McpRuntimeError,
  PluginAgentEntry,
  PluginLspEntry,
  PluginRuntimeBundle,
  PluginRuntimeSnapshot,
  PluginRuntimeVersions,
} from '../../domain/plugin/plugin-runtime.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { ModelCatalog } from '../runtime/model-catalog.ts';
import { SkillsTierCache } from '../skills/skills-tier-cache.ts';
import {
  collectLspServers,
  composeAgents,
  composeSkills,
  disabledServerKeys,
  readBaseMcpJson,
  toMcpBinding,
} from './plugin-runtime.bundle.ts';

interface PluginBaseBundle {
  entries: LoadedOrgPlugin[];
  mcpJson: CursorMcpJson;
  mcpErrors: Record<string, McpRuntimeError>;
  agents: PluginAgentEntry[];
  lspServers: PluginLspEntry[];
}

interface CachedBaseBundle {
  version: number;
  promise: Promise<PluginBaseBundle>;
}

interface CachedSkillsRegistry {
  pluginVersion: number;
  skillsVersion: number;
  promise: Promise<SkillRegistry>;
}

@Injectable()
export class PluginRuntimeAdapter extends PluginRuntimePort {
  private readonly versionByOrg = new Map<string, PluginRuntimeVersions>();
  private readonly baseBundles = new Map<string, CachedBaseBundle>();
  private readonly skillRegistries = new Map<string, CachedSkillsRegistry>();
  private readonly irCache = new Map<string, Map<string, PluginIr>>();

  constructor(
    private readonly plugins: PluginRegistryPort,
    private readonly layout: HostFsLayoutPort,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly secrets: SecretStorePort,
    private readonly tiers: SkillsTierCache,
  ) {
    super();
  }

  override bundle(orgId: string): Promise<PluginRuntimeBundle> {
    const versions = this.versionsOf(orgId);
    return this.bundleAt(orgId, versions);
  }

  override async snapshot(orgId: string): Promise<PluginRuntimeSnapshot> {
    const versions = this.versions(orgId);
    return { versions, bundle: await this.bundleAt(orgId, versions) };
  }

  override versions(orgId: string): PluginRuntimeVersions {
    return { ...this.versionsOf(orgId) };
  }

  override invalidate(orgId: string): void {
    const current = this.versionsOf(orgId);
    this.versionByOrg.set(orgId, {
      plugins: current.plugins + 1,
      skills: current.skills,
      ...(current.mcp === undefined ? {} : { mcp: current.mcp }),
    });
    this.baseBundles.delete(orgId);
    this.skillRegistries.delete(orgId);
    this.irCache.delete(orgId);
  }

  override invalidateSkills(orgId: string): void {
    const current = this.versionsOf(orgId);
    this.versionByOrg.set(orgId, {
      plugins: current.plugins,
      skills: current.skills + 1,
      ...(current.mcp === undefined ? {} : { mcp: current.mcp }),
    });
    this.skillRegistries.delete(orgId);
  }

  override clearOrg(orgId: string): void {
    this.versionByOrg.delete(orgId);
    this.baseBundles.delete(orgId);
    this.skillRegistries.delete(orgId);
    this.irCache.delete(orgId);
  }

  override restartMcp(orgId: string): void {
    const current = this.versionsOf(orgId);
    this.versionByOrg.set(orgId, {
      plugins: current.plugins,
      skills: current.skills,
      mcp: (current.mcp ?? 0) + 1,
    });
  }

  private versionsOf(orgId: string): PluginRuntimeVersions {
    let versions = this.versionByOrg.get(orgId);
    if (versions === undefined) {
      versions = { plugins: 0, skills: 0, mcp: 0 };
      this.versionByOrg.set(orgId, versions);
    }
    return versions;
  }

  private async bundleAt(
    orgId: string,
    versions: PluginRuntimeVersions,
  ): Promise<PluginRuntimeBundle> {
    const base = await this.baseBundleAt(orgId, versions.plugins);
    const skills = await this.skillsRegistryAt(orgId, versions, base);
    return {
      entries: base.entries,
      skills,
      mcpJson: base.mcpJson,
      ...(Object.keys(base.mcpErrors).length > 0 ? { mcpErrors: base.mcpErrors } : {}),
      agents: base.agents,
      lspServers: base.lspServers,
    };
  }

  private baseBundleAt(orgId: string, version: number): Promise<PluginBaseBundle> {
    const cached = this.baseBundles.get(orgId);
    if (cached !== undefined && cached.version === version) {
      return cached.promise;
    }
    const promise = this.createBaseBundle(orgId);
    const entry: CachedBaseBundle = { version, promise };
    this.baseBundles.set(orgId, entry);
    promise.catch(() => {
      if (this.baseBundles.get(orgId) === entry) {
        this.baseBundles.delete(orgId);
      }
    });
    return promise;
  }

  private skillsRegistryAt(
    orgId: string,
    versions: PluginRuntimeVersions,
    base: PluginBaseBundle,
  ): Promise<SkillRegistry> {
    const cached = this.skillRegistries.get(orgId);
    if (
      cached !== undefined &&
      cached.pluginVersion === versions.plugins &&
      cached.skillsVersion === versions.skills
    ) {
      return cached.promise;
    }
    const promise = composeSkills(this.layout.skillsDir(orgId), base.entries, this.tiers);
    const entry: CachedSkillsRegistry = {
      pluginVersion: versions.plugins,
      skillsVersion: versions.skills,
      promise,
    };
    this.skillRegistries.set(orgId, entry);
    promise.catch(() => {
      if (this.skillRegistries.get(orgId) === entry) {
        this.skillRegistries.delete(orgId);
      }
    });
    return promise;
  }

  private async createBaseBundle(orgId: string): Promise<PluginBaseBundle> {
    const entries: LoadedOrgPlugin[] = [];
    for (const record of await this.plugins.list(orgId)) {
      const raw = await this.loadIr(record);
      if (raw === undefined) {
        continue;
      }
      const approved = new Set(await this.plugins.approvals(orgId, record.name));
      const ir = applyGrantGating(raw, record.grants, approved);
      const baseConfig = pluginUserConfig(ir, record.options);
      entries.push({
        record,
        ir,
        userConfig: await withStoredSecrets(this.secrets, orgId, ir, baseConfig),
      });
    }
    const disabled = await disabledServerKeys(this.plugins, orgId);
    const merged = mergePluginMcpFragments(
      readBaseMcpJson(this.layout.mcpConfigPath(orgId)),
      entries.map((entry) => toMcpBinding(entry, disabled)),
    );
    const onDiagnostic: BindDiagnosticSink = (diagnostic: PluginDiagnostic) => {
      CONSOLE_LOGGER.warn(`[plugins] ${diagnostic.code}: ${diagnostic.message}`);
    };
    for (const diagnostic of merged.diagnostics) {
      onDiagnostic(diagnostic);
    }
    const resolvedVault = await resolveMcpVaultJson(
      merged.mcp,
      (key) => this.secrets.get(orgId, key),
      (message) => CONSOLE_LOGGER.warn(`[mcp] ${message}`),
    );
    const mcpErrors: Record<string, McpRuntimeError> = {};
    for (const skip of resolvedVault.skipped) {
      const entry = merged.mcp.mcpServers[skip.serverId];
      mcpErrors[skip.serverId] = {
        error: skip.error,
        transport: mcpTransportOf(entry),
      };
      onDiagnostic({
        level: 'error',
        code: 'mcp_vault_key_missing',
        message: `MCP server "${skip.serverId}" was skipped from this runtime: ${skip.error}`,
      });
    }
    return {
      entries,
      mcpJson: resolvedVault.mcpJson,
      mcpErrors,
      agents: composeAgents(
        entries,
        onDiagnostic,
        await ModelCatalog.load(orgId, this.providers, this.models),
      ),
      lspServers: collectLspServers(entries, disabled),
    };
  }

  private async loadIr(record: PluginInstallRecord): Promise<PluginIr | undefined> {
    const key = `${record.orgId}:${record.path}:${record.name}@${record.revision}`;
    const orgCache = this.irCache.get(record.orgId);
    const cached = orgCache?.get(key);
    if (cached) {
      return cached;
    }
    try {
      const result = await loadPluginIrFromDirectory({
        root: record.path,
        pluginData: record.dataPath,
      });
      if (orgCache) {
        orgCache.set(key, result.ir);
      } else {
        this.irCache.set(record.orgId, new Map([[key, result.ir]]));
      }
      return result.ir;
    } catch {
      return undefined;
    }
  }
}

function mcpTransportOf(entry: unknown): 'stdio' | 'http' | 'sse' {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    return 'http';
  }
  const row = entry as { command?: unknown; type?: unknown };
  if (typeof row.command === 'string') {
    return 'stdio';
  }
  return row.type === 'sse' ? 'sse' : 'http';
}
