import type { Logger } from '@harnesys/brix';
import type { OrgSettings } from '@harnesys/contracts';
import type {
  McpConnector,
  McpServerInfo,
  PackRegistration,
  SkillRegistry,
  StdioEntry,
  ToolDefinition,
  UrlEntry,
} from 'harnesys';
import {
  aliasTool,
  CONSOLE_LOGGER,
  createLoadSkillTool,
  McpRegistry as McpRegistryClass,
} from 'harnesys';
import type { PackRegistryPort } from '../../../domain/capabilities/pack-registry.port.ts';
import type {
  PluginRuntimeBundle,
  PluginRuntimePort,
  PluginRuntimeSnapshot,
} from '../../../domain/plugin/plugin-runtime.port.ts';
import { isHostWired } from '../../../domain/runtime/org-pack-list.ts';
import type { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import { createOrgPluginView, type OrgPluginView } from '../org-plugin-view.ts';
import type { OrgPluginWiring } from '../org-plugin-wiring.ts';
import { emptyBundle, emptySkillsRegistry, hashString } from './capability-host.support.ts';
import { LiveSkillRegistry } from './live-skill-registry.ts';

export interface CapabilityHostVersions {
  skills: number;
  plugins: number;
  mcp: number;
  packs: number;
  settings: string;
}

export interface CapabilityHostState {
  orgId: string;
  /** Monotonic revision incremented on every observable capability change. */
  revision: number;
  versions: CapabilityHostVersions;
  settings?: OrgSettings;
  plugin: OrgPluginWiring;
  /** Live skill registry: reads always delegate to the current skills store. */
  skills: SkillRegistry;
  /** Immutable tool definitions snapshot for this revision (MCP tools). */
  baseRegistry: Map<string, ToolDefinition>;
  /** Immutable pack registrations snapshot for this revision. */
  packRegistrations: PackRegistration[];
  listMcp: () => Promise<McpServerInfo[]>;
  applyMcp: (serverId: string, entry: StdioEntry | UrlEntry | null) => Promise<void>;
}

export interface CapabilityHostDeps {
  plugins: PluginRuntimePort;
  packRegistry?: PackRegistryPort | undefined;
  orgSettings: OrgSettingsPort;
  connector?: McpConnector | undefined;
  logger?: Logger;
}

interface RefreshFlags {
  first: boolean;
  pluginChanged: boolean;
  skillsChanged: boolean;
  packsChanged: boolean;
  settingsChanged: boolean;
  pluginMcpVersion: number;
  mcpReloadRequested: boolean;
  any: boolean;
}

export class CapabilityHost {
  private hostPacks: PackRegistration[] = [];
  private hostGeneration = 0;
  private revision = 0;
  private versions: CapabilityHostVersions = {
    skills: 0,
    plugins: 0,
    mcp: 0,
    packs: 0,
    settings: 'none',
  };
  private bundle?: PluginRuntimeBundle;
  private view?: OrgPluginView;
  private skillsRegistry?: SkillRegistry;
  private baseRegistry: Map<string, ToolDefinition> = new Map();
  private baseTools: ToolDefinition[] = [];
  private packRegistrations: PackRegistration[] = [];
  private settings: OrgSettings | undefined;
  private state?: CapabilityHostState;
  private operations: Promise<void> = Promise.resolve();
  private closing?: Promise<void>;
  private lastPackRevision = -1;
  private lastHostGeneration = -1;
  private lastMcpVersion = -1;
  private closed = false;
  private readonly mcpRegistry: McpRegistryClass;
  private readonly liveSkills: SkillRegistry;

  constructor(
    private readonly orgId: string,
    private readonly deps: CapabilityHostDeps,
  ) {
    this.mcpRegistry = new McpRegistryClass(deps.connector, CONSOLE_LOGGER);
    this.liveSkills = new LiveSkillRegistry(
      () => this.rawSkills(),
      () => this.ensureFresh(),
    );
  }

  attachHostPacks(registrations: PackRegistration[]): void {
    if (this.closed) {
      return;
    }
    this.hostPacks = registrations;
    this.hostGeneration += 1;
  }

  current(): Promise<CapabilityHostState> {
    return this.ensureFresh();
  }

  listMcp(): Promise<McpServerInfo[]> {
    return this.serialize(async () => {
      this.assertOpen();
      await this.refreshState();
      this.assertOpen();
      return await this.mcpRegistry.list();
    });
  }

  applyMcp(serverId: string, entry: StdioEntry | UrlEntry | null): Promise<void> {
    return this.serialize(async () => {
      this.assertOpen();
      await this.refreshState();
      this.assertOpen();
      await this.mcpRegistry.applyServer(serverId, entry);
      if (this.closed) {
        await this.mcpRegistry.closeAll().catch(() => undefined);
        this.assertOpen();
      }
      this.versions = { ...this.versions, mcp: this.versions.mcp + 1 };
      this.rebuildBaseTools();
      this.revision += 1;
      this.publishState();
    });
  }

  close(): Promise<void> {
    if (this.closing !== undefined) {
      return this.closing;
    }
    this.closing = this.serialize(async () => {
      if (this.closed) {
        return;
      }
      this.closed = true;
      await this.mcpRegistry.closeAll().catch(() => undefined);
      this.state = undefined;
    });
    return this.closing;
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = this.operations.then(work, work);
    this.operations = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error(`capability host for ${this.orgId} is closed`);
    }
  }

  private ensureFresh(): Promise<CapabilityHostState> {
    return this.serialize(() => {
      this.assertOpen();
      return this.refreshState();
    });
  }

  private async refreshState(): Promise<CapabilityHostState> {
    const pluginSnapshot = await this.deps.plugins.snapshot(this.orgId);
    this.assertOpen();
    const packRevision = this.deps.packRegistry?.revision() ?? 0;
    const settings = this.settingsOf();
    const settingsKey = hashString(JSON.stringify(settings ?? null));
    const flags = this.refreshFlagsOf(pluginSnapshot, packRevision, settingsKey);
    if (!flags.any) {
      return this.state as CapabilityHostState;
    }
    await this.applyRefresh(pluginSnapshot, packRevision, settings, settingsKey, flags);
    this.assertOpen();
    this.revision += 1;
    return this.publishState();
  }

  private refreshFlagsOf(
    pluginSnapshot: PluginRuntimeSnapshot,
    packRevision: number,
    settingsKey: string,
  ) {
    const first = this.state === undefined;
    const pluginChanged = first || this.versions.plugins !== pluginSnapshot.versions.plugins;
    const skillsChanged =
      first || pluginChanged || this.versions.skills !== pluginSnapshot.versions.skills;
    const hostChanged = this.hostGeneration !== this.lastHostGeneration;
    const packsChanged = first || this.lastPackRevision !== packRevision || hostChanged;
    const settingsChanged = first || this.versions.settings !== settingsKey;
    const pluginMcpVersion = pluginSnapshot.versions.mcp ?? 0;
    const mcpReloadRequested = !first && this.lastMcpVersion !== pluginMcpVersion;
    return {
      first,
      pluginChanged,
      skillsChanged,
      packsChanged,
      settingsChanged,
      pluginMcpVersion,
      mcpReloadRequested,
      any: pluginChanged || skillsChanged || packsChanged || settingsChanged || mcpReloadRequested,
    };
  }

  private async applyRefresh(
    pluginSnapshot: PluginRuntimeSnapshot,
    packRevision: number,
    settings: OrgSettings | undefined,
    settingsKey: string,
    flags: RefreshFlags,
  ): Promise<void> {
    if (flags.pluginChanged) {
      const { bundle } = pluginSnapshot;
      this.bundle = bundle;
      this.view = createOrgPluginView(bundle);
      this.skillsRegistry = bundle.skills;
      await this.mcpRegistry.reconcile(bundle.mcpJson, {
        forceReload: flags.mcpReloadRequested,
      });
      this.rebuildBaseTools();
      this.versions = {
        ...this.versions,
        plugins: pluginSnapshot.versions.plugins,
        mcp: this.versions.mcp + 1,
      };
      this.lastHostGeneration = this.hostGeneration;
      this.lastMcpVersion = flags.pluginMcpVersion;
    } else if (flags.skillsChanged) {
      this.skillsRegistry = pluginSnapshot.bundle.skills;
    }
    if (!flags.pluginChanged && flags.mcpReloadRequested) {
      await this.mcpRegistry.reload();
      this.rebuildBaseTools();
      this.versions = { ...this.versions, mcp: this.versions.mcp + 1 };
      this.lastMcpVersion = flags.pluginMcpVersion;
    }
    if (flags.skillsChanged) {
      this.versions = { ...this.versions, skills: pluginSnapshot.versions.skills };
    }
    if (flags.packsChanged) {
      this.packRegistrations = this.packRegistrationsOf();
      this.versions = { ...this.versions, packs: packRevision };
      this.lastPackRevision = packRevision;
      this.lastHostGeneration = this.hostGeneration;
    }
    if (flags.settingsChanged) {
      this.settings = settings;
      this.versions = { ...this.versions, settings: settingsKey };
    }
  }

  baseRegistrySnapshot(): Map<string, ToolDefinition> {
    return this.state?.baseRegistry ?? this.baseRegistry;
  }

  private async rawSkills(): Promise<SkillRegistry> {
    await this.ensureFresh();
    return this.skillsRegistry ?? emptySkillsRegistry();
  }

  private publishState(): CapabilityHostState {
    const view = this.view ?? createOrgPluginView(emptyBundle());
    const versions = { ...this.versions };
    const baseRegistry = this.baseRegistry;
    const baseTools = this.baseTools;
    const packRegistrations = this.packRegistrations;
    const settings = this.settings;
    const plugin: OrgPluginWiring = {
      view,
      skills: this.liveSkills,
      baseTools,
      makeRegistry: () => baseRegistry,
      makeLoadSkill: (skills, options) => {
        const loadSkill = createLoadSkillTool(skills, {
          installed: options?.installed ?? skills,
          ...(options?.sanctioned !== undefined ? { sanctioned: options.sanctioned } : {}),
        });
        return [loadSkill, aliasTool(loadSkill, 'Skill')];
      },
      listMcp: () => this.listMcp(),
      applyMcp: (serverId, entry) => this.applyMcp(serverId, entry),
      close: async () => {},
    };
    const state: CapabilityHostState = {
      orgId: this.orgId,
      revision: this.revision,
      versions,
      ...(settings === undefined ? {} : { settings }),
      plugin,
      skills: this.liveSkills,
      baseRegistry,
      packRegistrations,
      listMcp: () => this.listMcp(),
      applyMcp: (serverId, entry) => this.applyMcp(serverId, entry),
    };
    this.state = state;
    return state;
  }

  private rebuildBaseTools(): void {
    const tools = this.mcpRegistry.tools();
    this.baseTools = tools;
    this.baseRegistry = new Map(tools.map((tool) => [tool.name, tool] as const));
  }

  private packRegistrationsOf(): PackRegistration[] {
    const registry = this.deps.packRegistry;
    if (registry === undefined) {
      return [...this.hostPacks];
    }
    const addons = registry
      .registrations()
      .filter((registration) => !isHostWired(registration.pack.name));
    return [...this.hostPacks, ...addons];
  }

  private settingsOf(): OrgSettings | undefined {
    try {
      return this.deps.orgSettings.get(this.orgId);
    } catch {
      return undefined;
    }
  }
}
