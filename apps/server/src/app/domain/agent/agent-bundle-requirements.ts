import type {
  AgentBundleAgent,
  AgentBundleDependencyKind,
  AgentBundleExecutionProfile,
  AgentBundleMcpServer,
  AgentBundleSource,
  AgentPresetBody,
  WorkspaceRef,
} from '@harnesys/contracts';
import { DEFAULT_MODE_ID } from '@harnesys/contracts';
import type { BundleAgentEntry } from './agent-bundle.ts';
import {
  bundleSkillNamesOf,
  localModeIdsOfBundleNode,
  referencedMcpServersOf,
} from './agent-bundle.ts';

export interface BundleRequirement {
  key: string;
  kind: AgentBundleDependencyKind;
  name: string;
  requiredBy: string[];
  detail?: string;
  mcpServer?: AgentBundleMcpServer;
  sourceRef?: AgentBundleSource;
  executionProfileRef?: AgentBundleExecutionProfile;
  workspaceRef?: WorkspaceRef;
}

const PLACEHOLDER_PATTERN = /\$\{(secret|var):([^}]+)\}/g;

export function collectBundleRequirements(
  bundle: AgentPresetBody,
  entries: readonly BundleAgentEntry[],
): BundleRequirement[] {
  const requirements = new Map<string, BundleRequirement>();
  const mcpById = new Map(bundle.mcpServers.map((server) => [server.serverId, server]));
  const add = (requirement: Omit<BundleRequirement, 'requiredBy'>, requiredBy: string): void => {
    const existing = requirements.get(requirement.key);
    if (existing !== undefined) {
      if (!existing.requiredBy.includes(requiredBy)) {
        existing.requiredBy.push(requiredBy);
      }
      return;
    }
    requirements.set(requirement.key, { ...requirement, requiredBy: [requiredBy] });
  };
  for (const entry of entries) {
    collectNodeRequirements(entry, mcpById, add);
  }
  return [...requirements.values()];
}

function collectNodeRequirements(
  entry: BundleAgentEntry,
  mcpById: Map<string, AgentBundleMcpServer>,
  add: (requirement: Omit<BundleRequirement, 'requiredBy'>, requiredBy: string) => void,
): void {
  const { node, path } = entry;
  for (const skill of bundleSkillNamesOf(node)) {
    add({ key: `skill:${skill}`, kind: 'skill', name: skill }, path);
    const plugin = pluginPrefixOfSkill(skill);
    if (plugin !== null) {
      add({ key: `plugin:${plugin}`, kind: 'plugin', name: plugin }, path);
    }
  }
  for (const server of referencedMcpServersOf(node)) {
    const definition = mcpById.get(server);
    add(
      {
        key: `mcp:${server}`,
        kind: 'mcp',
        name: server,
        ...(definition !== undefined ? { mcpServer: definition } : {}),
      },
      path,
    );
    const plugin = pluginPrefixOfMcp(server);
    if (plugin !== null) {
      add({ key: `plugin:${plugin}`, kind: 'plugin', name: plugin }, path);
    }
    if (definition !== undefined) {
      collectPlaceholders([definition], path, add);
    }
  }
  for (const [plugin, enabled] of Object.entries(node.enabledPlugins)) {
    if (enabled) {
      add({ key: `plugin:${plugin}`, kind: 'plugin', name: plugin }, path);
    }
  }
  for (const secret of node.secretNames) {
    add({ key: `secret:secret:${secret}`, kind: 'secret', name: `secret:${secret}` }, path);
  }
  collectPlaceholders([node.config, node.hooks], path, add);
  collectSourceRequirements(node, path, add);
  collectModeRequirements(node, path, add);
  collectProfileAndDepartment(node, path, add);
  collectWorkspaceRequirement(node, path, add);
}

function collectSourceRequirements(
  node: AgentBundleAgent,
  path: string,
  add: (requirement: Omit<BundleRequirement, 'requiredBy'>, requiredBy: string) => void,
): void {
  for (const source of node.sources) {
    add(
      {
        key: `source:${source.id}`,
        kind: 'source',
        name: source.name ?? source.id,
        sourceRef: source,
        ...(source.shared ? {} : { detail: 'workspace source' }),
      },
      path,
    );
  }
}

function collectModeRequirements(
  node: AgentBundleAgent,
  path: string,
  add: (requirement: Omit<BundleRequirement, 'requiredBy'>, requiredBy: string) => void,
): void {
  const modeId = node.defaultModeId ?? null;
  if (modeId === null || modeId === DEFAULT_MODE_ID) {
    return;
  }
  if (localModeIdsOfBundleNode(node).has(modeId)) {
    return;
  }
  add(
    {
      key: `mode:${modeId}`,
      kind: 'mode',
      name: modeId,
      detail: 'organization mode preset',
    },
    path,
  );
}

function collectProfileAndDepartment(
  node: AgentBundleAgent,
  path: string,
  add: (requirement: Omit<BundleRequirement, 'requiredBy'>, requiredBy: string) => void,
): void {
  if (node.executionProfile) {
    add(
      {
        key: `executionProfile:${node.executionProfile.id}`,
        kind: 'executionProfile',
        name: node.executionProfile.name ?? node.executionProfile.id,
        executionProfileRef: node.executionProfile,
      },
      path,
    );
  }
  const departmentName = node.departmentName?.trim();
  if (departmentName) {
    add(
      {
        key: `department:${departmentName.toLowerCase()}`,
        kind: 'department',
        name: departmentName,
      },
      path,
    );
  }
}

function collectWorkspaceRequirement(
  node: AgentBundleAgent,
  path: string,
  add: (requirement: Omit<BundleRequirement, 'requiredBy'>, requiredBy: string) => void,
): void {
  const ref = node.defaultWorkspaceRef;
  if (ref?.kind !== 'folder') {
    return;
  }
  add(
    {
      key: `workspace:${ref.path}`,
      kind: 'workspace',
      name: ref.path,
      workspaceRef: ref,
    },
    path,
  );
}

function collectPlaceholders(
  values: unknown[],
  path: string,
  add: (requirement: Omit<BundleRequirement, 'requiredBy'>, requiredBy: string) => void,
): void {
  const seen = new Set<string>();
  for (const value of values) {
    scanStrings(value, seen);
  }
  for (const key of seen) {
    add({ key: `secret:${key}`, kind: 'secret', name: key }, path);
  }
}

function scanStrings(value: unknown, out: Set<string>): void {
  if (typeof value === 'string') {
    for (const match of value.matchAll(PLACEHOLDER_PATTERN)) {
      const kind = match[1] ?? 'secret';
      const name = match[2]?.trim() ?? '';
      if (name.length > 0) {
        out.add(`${kind}:${name}`);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      scanStrings(item, out);
    }
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) {
      scanStrings(item, out);
    }
  }
}

function pluginPrefixOfMcp(serverId: string): string | null {
  if (!serverId.startsWith('plugin:')) {
    return null;
  }
  const rest = serverId.slice('plugin:'.length);
  const index = rest.indexOf(':');
  return index > 0 ? rest.slice(0, index) : null;
}

function pluginPrefixOfSkill(name: string): string | null {
  const index = name.indexOf(':');
  return index > 0 ? name.slice(0, index) : null;
}
