import { readFileSync } from 'node:fs';
import type {
  AgentModelRef,
  BindDiagnosticSink,
  CursorMcpJson,
  LspServerSpec,
  McpServerEntries,
  McpServerSpec,
  PluginComponent,
  PluginMcpBinding,
  SkillRegistry,
  UserConfigContentOptions,
} from 'harnesys';
import {
  bindAgentComponents,
  bindSkillComponents,
  composeSkillRegistries,
  pluginAgentNameOf,
  substituteUserConfig,
} from 'harnesys';
import { FsSkillRegistry } from 'harnesys/adapters/node';
import { buildReactGraph } from '../../application/agents/react-preset.ts';
import type { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import type {
  LoadedOrgPlugin,
  PluginAgentEntry,
  PluginLspEntry,
} from '../../domain/plugin/plugin-runtime.port.ts';
import type { ModelCatalog } from '../runtime/model-catalog.ts';
import type { SkillsTierCache } from '../skills/skills-tier-cache.ts';

function readSkillFile(file: string): string {
  return readFileSync(file, 'utf8');
}

export async function composeSkills(
  orgRoot: string,
  entries: LoadedOrgPlugin[],
  tiers: SkillsTierCache,
): Promise<SkillRegistry> {
  const bound = await Promise.all(
    entries.map((entry) => bindSkillComponents(entry.ir, readSkillFile, entry.userConfig)),
  );
  return composeSkillRegistries([
    ...tiers.registries(),
    new FsSkillRegistry({ roots: [orgRoot], origin: 'org' }),
    ...bound,
  ]);
}

export async function disabledServerKeys(
  plugins: PluginRegistryPort,
  orgId: string,
): Promise<Set<string>> {
  return new Set(
    (await plugins.listDisabledServers(orgId)).map(
      (entry) => `plugin:${entry.pluginName}:${entry.serverId}`,
    ),
  );
}

function isNativeMcp(
  component: PluginComponent,
): component is PluginComponent & { spec: McpServerSpec } {
  return component.kind === 'mcp-server' && component.status === 'native';
}

export function toMcpBinding(
  entry: LoadedOrgPlugin,
  disabled: ReadonlySet<string>,
): PluginMcpBinding {
  return {
    name: entry.record.name,
    pluginRoot: entry.record.path,
    pluginData: entry.record.dataPath,
    servers: entry.ir.components
      .filter(isNativeMcp)
      .map((component) => component.spec)
      .filter((spec) => !disabled.has(`plugin:${entry.record.name}:${spec.serverId}`)),
    userConfig: entry.userConfig,
  };
}

function isNativeLsp(
  component: PluginComponent,
): component is PluginComponent & { spec: LspServerSpec } {
  return component.kind === 'lsp-server' && component.status === 'native';
}

export function collectLspServers(
  entries: LoadedOrgPlugin[],
  disabled: ReadonlySet<string>,
): PluginLspEntry[] {
  const out: PluginLspEntry[] = [];
  for (const entry of entries) {
    for (const component of entry.ir.components) {
      if (!isNativeLsp(component)) {
        continue;
      }
      const serverId = pluginLspServerId(entry.record.name, component.spec.serverId);
      const substituted = substituteLspSpec(component.spec, entry.userConfig);
      if (substituted === undefined) {
        continue;
      }
      out.push({
        serverId,
        plugin: entry.record.name,
        spec: substituted,
        disabled: disabled.has(serverId),
      });
    }
  }
  return out;
}

export function pluginLspServerId(pluginName: string, serverId: string): string {
  return `plugin:${pluginName}:${serverId}`;
}

function substituteLspSpec(
  spec: LspServerSpec,
  userConfig: UserConfigContentOptions,
): LspServerSpec | undefined {
  const substitute = (value: string): string | undefined => {
    const result = substituteUserConfig(value, userConfig.values, userConfig.sensitiveKeys);
    return typeof result === 'string' ? result : undefined;
  };
  const command = substitute(spec.command);
  if (command === undefined) {
    return undefined;
  }
  if (spec.args === undefined) {
    return { ...spec, command };
  }
  const args: string[] = [];
  for (const arg of spec.args) {
    const substituted = substitute(arg);
    if (substituted === undefined) {
      return undefined;
    }
    args.push(substituted);
  }
  return { ...spec, command, args };
}

export function composeAgents(
  entries: LoadedOrgPlugin[],
  onDiagnostic: BindDiagnosticSink,
  catalog: ModelCatalog,
): PluginAgentEntry[] {
  const out: PluginAgentEntry[] = [];
  for (const entry of entries) {
    const bound = bindAgentComponents(entry.ir, {
      resolveModel: (ref: string) => resolvePluginModel(ref, catalog),
      onDiagnostic,
      userConfig: entry.userConfig,
      packIndex: undefined,
    });
    for (const agent of bound) {
      out.push({
        id: agent.id,
        plugin: entry.record.name,
        name: pluginAgentNameOf(agent.id),
        definition: { ...agent.definition, graph: buildReactGraph() },
      });
    }
  }
  return out;
}

function resolvePluginModel(ref: string, catalog: ModelCatalog): AgentModelRef | null {
  const separator = ref.indexOf('/');
  const modelName = separator === -1 ? ref : ref.slice(separator + 1);
  const provider =
    separator === -1
      ? catalog.listProviders().find((row) => catalog.modelOf(row.id, modelName) !== undefined)
      : catalog.providerByName(ref.slice(0, separator));
  if (provider === undefined) {
    return null;
  }
  const model = catalog.modelOf(provider.id, modelName);
  return model === undefined ? null : { provider: provider.name, model: model.name };
}

export function readBaseMcpJson(path: string): CursorMcpJson {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { mcpServers?: unknown };
    if (typeof parsed.mcpServers === 'object' && parsed.mcpServers !== null) {
      return { mcpServers: parsed.mcpServers as McpServerEntries };
    }
  } catch {
    // missing or invalid org mcp.json: plugin servers merge into an empty base
  }
  return { mcpServers: {} };
}
