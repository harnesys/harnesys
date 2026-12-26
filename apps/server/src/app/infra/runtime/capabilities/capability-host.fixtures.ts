import type { OrgSettings, OrgSettingsPatch } from '@harnesys/contracts';
import { applyOrgSettingsPatch, OrgSettingsSchema } from '@harnesys/contracts';
import type {
  CursorMcpJson,
  McpConnection,
  McpConnector,
  McpServerConfig,
  PackRegistration,
  SkillRegistry,
} from 'harnesys';
import { definePack, registerPack } from 'harnesys';
import { PackRegistryPort } from '../../../domain/capabilities/pack-registry.port.ts';
import type {
  PluginRuntimeBundle,
  PluginRuntimeSnapshot,
  PluginRuntimeVersions,
} from '../../../domain/plugin/plugin-runtime.port.ts';
import { PluginRuntimePort } from '../../../domain/plugin/plugin-runtime.port.ts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import { CapabilityHosts } from './capability-hosts.ts';

export class MemorySettings extends OrgSettingsPort {
  value = OrgSettingsSchema.parse({});

  get(): OrgSettings {
    return this.value;
  }

  load(): Promise<OrgSettings> {
    return Promise.resolve(this.value);
  }

  set(_orgId: string, patch: OrgSettingsPatch): Promise<OrgSettings> {
    this.value = applyOrgSettingsPatch(this.value, patch);
    return Promise.resolve(this.value);
  }

  evict(): void {}
}

export class FakePackRegistry extends PackRegistryPort {
  private readonly byName = new Map<string, PackRegistration>();
  private revisionValue = 0;

  register(name: string, registration: PackRegistration): void {
    this.byName.set(name, registration);
    this.revisionValue += 1;
  }

  unregister(name: string): void {
    if (this.byName.delete(name)) {
      this.revisionValue += 1;
    }
  }

  registrations(): PackRegistration[] {
    return [...this.byName.values()];
  }

  find(name: string): PackRegistration | undefined {
    return this.byName.get(name);
  }

  revision(): number {
    return this.revisionValue;
  }
}

export class FakeConnector implements McpConnector {
  readonly connects: McpServerConfig[] = [];
  readonly closes: string[] = [];

  async connect(config: McpServerConfig): Promise<McpConnection> {
    this.connects.push(config);
    const serverId = config.serverId;
    const tools = [
      { name: 'echo', description: `${serverId} echo`, inputSchema: { type: 'object' } },
    ];
    return {
      serverId,
      listTools: async () => tools,
      callTool: async (name, input) => ({ serverId, name, input }),
      listResources: async () => ({ resources: [] }),
      readResource: async () => ({ contents: [] }),
      close: async () => {
        this.closes.push(serverId);
      },
    };
  }
}

export class GatedConnector extends FakeConnector {
  readonly started: Promise<void>;
  private readonly gate: Promise<void>;
  private readonly markStarted!: () => void;
  private readonly releaseGate!: () => void;

  constructor() {
    super();
    this.started = new Promise<void>((resolve) => {
      Object.defineProperty(this, 'markStarted', { value: resolve });
    });
    this.gate = new Promise<void>((resolve) => {
      Object.defineProperty(this, 'releaseGate', { value: resolve });
    });
  }

  override async connect(config: McpServerConfig): Promise<McpConnection> {
    this.markStarted();
    await this.gate;
    return await super.connect(config);
  }

  release(): void {
    this.releaseGate();
  }
}

function skillsOf(label: string): SkillRegistry {
  const registry: SkillRegistry & { label: string } = {
    label,
    list: async () => [{ name: label, description: `${label} skill`, origin: 'org' }],
    load: async (id: string) => {
      if (id !== label) {
        throw new Error(`unknown skill: ${id}`);
      }
      return { name: label, description: `${label} skill`, instructions: `body ${label}` };
    },
    loadFile: async () => ({ path: 'file', content: 'content' }),
    reload: async () => {},
  };
  return registry;
}

export function packOf(name: string): PackRegistration {
  return registerPack(
    definePack({
      name,
      version: '1.0.0',
      description: name,
      meta: { tools: [], skills: [], hasSettings: false },
      create: () => ({ tools: [] }),
    }),
  );
}

export class FakePlugins extends PluginRuntimePort {
  private readonly versionsByOrg = new Map<string, PluginRuntimeVersions>();
  private readonly skillsLabel = new Map<string, string>();
  private readonly mcpByOrg = new Map<string, CursorMcpJson>();
  failNextSnapshot?: Error;

  setMcp(orgId: string, mcpJson: CursorMcpJson): void {
    this.mcpByOrg.set(orgId, mcpJson);
  }

  override async bundle(orgId: string): Promise<PluginRuntimeBundle> {
    return this.bundleOf(orgId);
  }

  override async snapshot(orgId: string): Promise<PluginRuntimeSnapshot> {
    if (this.failNextSnapshot !== undefined) {
      const error = this.failNextSnapshot;
      this.failNextSnapshot = undefined;
      throw error;
    }
    const versions = this.versions(orgId);
    return { versions, bundle: this.bundleOf(orgId) };
  }

  override invalidate(orgId: string): void {
    const current = this.current(orgId);
    this.versionsByOrg.set(orgId, {
      plugins: current.plugins + 1,
      skills: current.skills,
      ...(current.mcp === undefined ? {} : { mcp: current.mcp }),
    });
  }

  override invalidateSkills(orgId: string): void {
    const current = this.current(orgId);
    this.versionsByOrg.set(orgId, {
      plugins: current.plugins,
      skills: current.skills + 1,
      ...(current.mcp === undefined ? {} : { mcp: current.mcp }),
    });
    this.skillsLabel.set(orgId, `skill${String(current.skills + 1)}`);
  }

  override restartMcp(orgId: string): void {
    const current = this.current(orgId);
    this.versionsByOrg.set(orgId, {
      plugins: current.plugins,
      skills: current.skills,
      mcp: (current.mcp ?? 0) + 1,
    });
  }

  override versions(orgId: string): PluginRuntimeVersions {
    return { ...this.current(orgId) };
  }

  private bundleOf(orgId: string): PluginRuntimeBundle {
    const label = this.skillsLabel.get(orgId) ?? 'skill0';
    return {
      entries: [],
      skills: skillsOf(label),
      mcpJson: this.mcpByOrg.get(orgId) ?? { mcpServers: {} },
      agents: [],
      lspServers: [],
    };
  }

  private current(orgId: string): PluginRuntimeVersions {
    return this.versionsByOrg.get(orgId) ?? { plugins: 0, skills: 0, mcp: 0 };
  }
}

export const ORG = 'org-live';

export function setup(connector: FakeConnector = new FakeConnector()) {
  const plugins = new FakePlugins();
  const settings = new MemorySettings();
  const packs = new FakePackRegistry();
  const hosts = new CapabilityHosts({
    plugins,
    packRegistry: packs,
    orgSettings: settings,
    connector,
  });
  return { plugins, settings, packs, connector, hosts };
}
