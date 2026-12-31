import type {
  AgentDefinition,
  AgentRosterEntry,
  CursorMcpJson,
  LspServerSpec,
  PluginIr,
  SkillRegistry,
  UserConfigContentOptions,
} from 'harnesys';
import type { PluginInstallRecord } from './plugin.ts';

export interface LoadedOrgPlugin {
  record: PluginInstallRecord;
  ir: PluginIr;
  userConfig: UserConfigContentOptions;
}

export interface PluginAgentEntry {
  id: string;
  plugin: string;
  name: string;
  definition: AgentDefinition;
}

export interface PluginLspEntry {
  serverId: string;
  plugin: string;
  spec: LspServerSpec;
  disabled: boolean;
}

export interface McpRuntimeError {
  error: string;
  transport: 'stdio' | 'http' | 'sse';
}

export interface PluginRuntimeBundle {
  entries: LoadedOrgPlugin[];
  skills: SkillRegistry;
  mcpJson: CursorMcpJson;
  /** Enabled MCP servers skipped before launch (for example a missing vault key). */
  mcpErrors?: Record<string, McpRuntimeError>;
  agents: PluginAgentEntry[];
  lspServers: PluginLspEntry[];
}

export interface PluginRuntimeVersions {
  plugins: number;
  skills: number;
  mcp?: number;
}

export interface PluginRuntimeSnapshot {
  versions: PluginRuntimeVersions;
  bundle: PluginRuntimeBundle;
}

export function bundleHasPlugins(bundle: PluginRuntimeBundle): boolean {
  return bundle.entries.length > 0;
}

export function pluginRosterEntries(agents: PluginAgentEntry[]): AgentRosterEntry[] {
  return agents.map((agent) => ({
    id: agent.id,
    name: agent.name,
    plugin: agent.plugin,
  }));
}

export abstract class PluginRuntimePort {
  abstract bundle(orgId: string): Promise<PluginRuntimeBundle>;
  /** Plugin, MCP, LSP or skill configuration changed: bump the plugin version. */
  abstract invalidate(orgId: string): void;
  /** Only org/skill tier skill files changed: bump the skills version and reuse plugin wiring. */
  invalidateSkills(orgId: string): void {
    this.invalidate(orgId);
  }
  /** Force MCP servers to reconnect with their current config. */
  restartMcp(orgId: string): void {
    this.invalidate(orgId);
  }
  /** Drop per-org caches on org teardown. */
  clearOrg(_orgId: string): void {}
  versions(_orgId: string): PluginRuntimeVersions {
    return { plugins: 0, skills: 0 };
  }
  async snapshot(orgId: string): Promise<PluginRuntimeSnapshot> {
    const versions = this.versions(orgId);
    return { versions, bundle: await this.bundle(orgId) };
  }
}
