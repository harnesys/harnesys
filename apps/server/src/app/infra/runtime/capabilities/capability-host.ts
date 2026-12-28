import type { Logger } from '@harnesys/brix';
import type { OrgSettings } from '@harnesys/contracts';
import {
  aliasTool,
  CONSOLE_LOGGER,
  createLoadSkillTool,
  type McpConnector,
  McpRegistry as McpRegistryClass,
  type McpServerInfo,
  type PackRegistration,
  type SkillRegistry,
  type StdioEntry,
  type ToolDefinition,
  type UrlEntry,
} from 'harnesys';
import type { PackRegistryPort } from '../../../domain/capabilities/pack-registry.port.ts';
import type {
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
  private view?: OrgPluginView;
  private skillsRegistry?: SkillRegistry;
  private baseRegistry: Map<string, ToolDefinition> = new Map();
  private baseTools: ToolDefinition[] = [];
  private packRegistrations: PackRegistration[] = [];
  private settings: OrgSettings | undefined;
  private state?: CapabilityHostState;
  private operations: Promise<void> = Promise.resolve();
  private pendingOps = 0;
  private closing?: Promise<void>;
  private last = { packs: -1, host: -1, mcp: -1, settings: undefined as number | undefined };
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
      () => this.current(),
    );
  }

  attachHostPacks(registrations: PackRegistration[]): void {
    if (!this.closed) {
      this.hostPacks = registrations;
      this.hostGeneration += 1;
    }
  }

  current(): Promise<CapabilityHostState> {
    if (this.pendingOps === 0 && !this.closed && this.closing === undefined && this.isFresh()) {
      return Promise.resolve(this.state as CapabilityHostState);
    }
    return this.serialize(() => {
      this.assertOpen();
      return this.refreshState();
    });
  }

  listMcp(): Promise<McpServerInfo[]> {
    return this.serialize(async () => {
      this.assertOpen();
      await this.refreshState();
      return await this.mcpRegistry.list();
    });
  }

  applyMcp(serverId: string, entry: StdioEntry | UrlEntry | null): Promise<void> {
    return this.serialize(async () => {
      this.assertOpen();
      await this.refreshState();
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
      if (!this.closed) {
        this.closed = true;
        await this.mcpRegistry.closeAll().catch(() => undefined);
        this.state = undefined;
      }
    });
    return this.closing;
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    this.pendingOps += 1;
    const run = this.operations.then(work, work);
    const done = () => {
      this.pendingOps -= 1;
    };
    this.operations = run.then(done, done);
    return run;
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error(`capability host for ${this.orgId} is closed`);
    }
  }

  private isFresh(): boolean {
    if (this.state === undefined) {
      return false;
    }
    const sv = this.deps.orgSettings.version?.(this.orgId);
    const pr = this.deps.packRegistry?.revision() ?? 0;
    const pv = this.deps.plugins.versions(this.orgId);
    return (
      sv !== undefined &&
      sv === this.last.settings &&
      pr === this.last.packs &&
      this.hostGeneration === this.last.host &&
      pv.plugins === this.versions.plugins &&
      pv.skills === this.versions.skills &&
      (pv.mcp ?? 0) === this.last.mcp
    );
  }

  private async refreshState(): Promise<CapabilityHostState> {
    if (this.isFresh()) {
      return this.state as CapabilityHostState;
    }
    const snap = await this.deps.plugins.snapshot(this.orgId);
    this.assertOpen();
    const packRev = this.deps.packRegistry?.revision() ?? 0;
    const sv = this.deps.orgSettings.version?.(this.orgId);
    const reuse = this.state !== undefined && sv !== undefined && sv === this.last.settings;
    const settings = reuse ? this.settings : this.settingsOf();
    const settingsKey = reuse
      ? this.versions.settings
      : hashString(JSON.stringify(settings ?? null));
    const flags = this.refreshFlagsOf(snap, packRev, settingsKey);
    if (!flags.any) {
      this.last.settings = sv;
      return this.state as CapabilityHostState;
    }
    await this.applyRefresh(snap, packRev, settings, settingsKey, flags);
    this.assertOpen();
    this.last.settings = sv;
    this.revision += 1;
    return this.publishState();
  }

  private refreshFlagsOf(snap: PluginRuntimeSnapshot, packRev: number, key: string): RefreshFlags {
    const first = this.state === undefined;
    const pluginChanged = first || this.versions.plugins !== snap.versions.plugins;
    const skillsChanged = first || pluginChanged || this.versions.skills !== snap.versions.skills;
    const packsChanged =
      first || this.last.packs !== packRev || this.hostGeneration !== this.last.host;
    const settingsChanged = first || this.versions.settings !== key;
    const pluginMcpVersion = snap.versions.mcp ?? 0;
    const mcpReloadRequested = !first && this.last.mcp !== pluginMcpVersion;
    const any =
      pluginChanged || skillsChanged || packsChanged || settingsChanged || mcpReloadRequested;
    return {
      pluginChanged,
      skillsChanged,
      packsChanged,
      settingsChanged,
      pluginMcpVersion,
      mcpReloadRequested,
      any,
    };
  }

  private async applyRefresh(
    snap: PluginRuntimeSnapshot,
    packRev: number,
    settings: OrgSettings | undefined,
    settingsKey: string,
    flags: RefreshFlags,
  ): Promise<void> {
    const next = { ...this.versions };
    const forceReload = flags.mcpReloadRequested;
    if (flags.pluginChanged) {
      this.view = createOrgPluginView(snap.bundle);
      await this.mcpRegistry.reconcile(snap.bundle.mcpJson, { forceReload });
      this.rebuildBaseTools();
      next.plugins = snap.versions.plugins;
      next.mcp += 1;
      this.last.host = this.hostGeneration;
      this.last.mcp = flags.pluginMcpVersion;
    } else if (forceReload) {
      await this.mcpRegistry.reload();
      this.rebuildBaseTools();
      next.mcp += 1;
      this.last.mcp = flags.pluginMcpVersion;
    }
    if (flags.skillsChanged) {
      this.skillsRegistry = snap.bundle.skills;
      next.skills = snap.versions.skills;
    }
    if (flags.packsChanged) {
      this.packRegistrations = this.packRegistrationsOf();
      next.packs = packRev;
      this.last.packs = packRev;
      this.last.host = this.hostGeneration;
    }
    if (flags.settingsChanged) {
      this.settings = settings;
      next.settings = settingsKey;
    }
    this.versions = next;
  }

  baseRegistrySnapshot(): Map<string, ToolDefinition> {
    return this.state?.baseRegistry ?? this.baseRegistry;
  }

  private async rawSkills(): Promise<SkillRegistry> {
    await this.current();
    return this.skillsRegistry ?? emptySkillsRegistry();
  }

  private publishState(): CapabilityHostState {
    const view = this.view ?? createOrgPluginView(emptyBundle());
    const { baseRegistry, baseTools, packRegistrations, settings } = this;
    const listMcp = () => this.listMcp();
    const applyMcp = (serverId: string, entry: StdioEntry | UrlEntry | null) =>
      this.applyMcp(serverId, entry);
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
      listMcp,
      applyMcp,
      close: async () => {},
    };
    this.state = {
      orgId: this.orgId,
      revision: this.revision,
      versions: { ...this.versions },
      ...(settings === undefined ? {} : { settings }),
      plugin,
      skills: this.liveSkills,
      baseRegistry,
      packRegistrations,
      listMcp,
      applyMcp,
    };
    return this.state;
  }

  private rebuildBaseTools(): void {
    this.baseTools = this.mcpRegistry.tools();
    this.baseRegistry = new Map(this.baseTools.map((tool) => [tool.name, tool] as const));
  }

  private packRegistrationsOf(): PackRegistration[] {
    const addons =
      this.deps.packRegistry?.registrations().filter((r) => !isHostWired(r.pack.name)) ?? [];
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
