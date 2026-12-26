import type { McpServerInfo, SkillRegistry, StdioEntry, ToolDefinition, UrlEntry } from 'harnesys';
import {
  aliasTool,
  CONSOLE_LOGGER,
  createLoadSkillTool,
  createToolRegistry,
  McpRegistry as McpRegistryClass,
} from 'harnesys';
import type { PluginRuntimeBundle } from '../../domain/plugin/plugin-runtime.port.ts';
import { createOrgPluginView, type OrgPluginView } from './org-plugin-view.ts';

export interface OrgPluginWiring {
  view: OrgPluginView;
  skills: SkillRegistry;
  baseTools: ToolDefinition[];
  makeRegistry: () => Map<string, ToolDefinition>;
  makeLoadSkill: (
    registry: SkillRegistry,
    options?: {
      sanctioned?: ReadonlySet<string>;
      installed?: SkillRegistry;
    },
  ) => ToolDefinition[];
  listMcp: () => Promise<McpServerInfo[]>;
  applyMcp: (serverId: string, entry: StdioEntry | UrlEntry | null) => Promise<void>;
  close: () => Promise<void>;
}

export interface OrgPluginWiringCore {
  view: OrgPluginView;
  baseTools: ToolDefinition[];
  makeRegistry: () => Map<string, ToolDefinition>;
  listMcp: () => Promise<McpServerInfo[]>;
  applyMcp: (serverId: string, entry: StdioEntry | UrlEntry | null) => Promise<void>;
  close: () => Promise<void>;
}

export interface OrgPluginRuntimeSource {
  bundle(orgId: string): Promise<PluginRuntimeBundle>;
}

export async function createOrgPluginWiringCore(
  bundle: PluginRuntimeBundle,
): Promise<OrgPluginWiringCore> {
  const mcpRegistry = new McpRegistryClass(undefined, CONSOLE_LOGGER);
  await mcpRegistry.loadJson(bundle.mcpJson);
  const registry = createToolRegistry(mcpRegistry.tools());

  function refreshRegistry(): void {
    registry.clear();
    for (const def of mcpRegistry.tools()) {
      registry.set(def.name, def);
    }
  }

  return {
    view: createOrgPluginView(bundle),
    baseTools: mcpRegistry.tools(),
    makeRegistry: () => registry,
    listMcp: () => mcpRegistry.list(),
    applyMcp: async (serverId, entry) => {
      if (entry === null) {
        await mcpRegistry.forget(serverId);
      } else {
        await mcpRegistry.disable(serverId);
        await mcpRegistry.loadJson({ mcpServers: { [serverId]: entry } });
      }
      refreshRegistry();
    },
    close: () => mcpRegistry.closeAll(),
  };
}

export function orgPluginWiringOf(
  core: OrgPluginWiringCore,
  bundle: PluginRuntimeBundle,
): OrgPluginWiring {
  return {
    view: core.view,
    skills: bundle.skills,
    baseTools: core.baseTools,
    makeRegistry: core.makeRegistry,
    makeLoadSkill: (skills: SkillRegistry, options) => {
      const loadSkill = createLoadSkillTool(skills, {
        installed: options?.installed ?? skills,
        ...(options?.sanctioned !== undefined ? { sanctioned: options.sanctioned } : {}),
      });
      return [loadSkill, aliasTool(loadSkill, 'Skill')];
    },
    listMcp: core.listMcp,
    applyMcp: core.applyMcp,
    close: core.close,
  };
}

export async function wireOrgPlugins(
  plugins: OrgPluginRuntimeSource,
  orgId: string,
): Promise<OrgPluginWiring> {
  const bundle = await plugins.bundle(orgId);
  const core = await createOrgPluginWiringCore(bundle);
  return orgPluginWiringOf(core, bundle);
}
