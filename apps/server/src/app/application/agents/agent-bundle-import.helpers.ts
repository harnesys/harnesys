import type {
  AgentBundleAgent,
  AgentBundleSource,
  AgentHook,
  CreateAgentBody,
  WorkspaceRef,
} from '@harnesys/contracts';
import { DEFAULT_MODE_ID } from '@harnesys/contracts';
import {
  bundleConfigForExport,
  localModeIdsOfBundleNode,
} from '../../domain/agent/agent-bundle.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import type { ExecutionProfileRecord } from '../../domain/execution-profile/execution-profile.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { uniqueAgentName } from './agent.helpers.ts';
import { validateAgentWorkspaceRef } from './agent-workspace-ref.ts';

export interface ImportContext {
  orgId: string;
  sources: SourceRecord[];
  profiles: ExecutionProfileRecord[];
  departments: DepartmentRecord[];
  modeIds: Set<string>;
  warnings: string[];
}

export interface WorkspaceDeps {
  sources: SourceRegistryPort;
  layout: HostFsLayoutPort;
  machine: MachineConfigPort;
}

export async function buildImportBody(input: {
  node: AgentBundleAgent;
  path: string;
  parentId: string | null;
  requestedName: string | undefined;
  context: ImportContext;
  agents: AgentRegistryPort;
  workspace: WorkspaceDeps;
}): Promise<CreateAgentBody> {
  const { node, parentId, context } = input;
  const name = await uniqueAgentName(input.agents, context.orgId, input.requestedName ?? node.name);
  const sourceBindings = resolveSourceBindings(node, input.path, context);
  const defaultModeId = resolveDefaultModeId(node, input.path, context);
  const executionProfileId = resolveExecutionProfileId(node, input.path, context);
  const departmentId = resolveDepartmentId(node, input.path, context);
  const defaultWorkspaceRef = await resolveWorkspaceRef(input);
  return {
    name,
    role: node.role,
    instructions: node.instructions,
    ...(node.budgetUsdDaily !== undefined && node.budgetUsdDaily !== null
      ? { budgetUsdDaily: node.budgetUsdDaily }
      : {}),
    level: parentId === null ? 'top' : 'delegate',
    parentId,
    skills: [...node.skills],
    mcpServers: [...node.mcpServers],
    enabledPlugins: { ...node.enabledPlugins },
    defaultModeId,
    defaultWorkspaceRef,
    sharedSourceIds: sourceBindings.sharedSourceIds,
    sourceLevels: sourceBindings.sourceLevels,
    secretNames: [...node.secretNames],
    config: bundleConfigForExport(node.config),
    hooks: [],
    ...(executionProfileId !== null ? { executionProfileId } : {}),
    ...(departmentId !== null ? { departmentId } : {}),
  };
}

function resolveSourceBindings(
  node: AgentBundleAgent,
  path: string,
  context: ImportContext,
): { sharedSourceIds: string[]; sourceLevels: Record<string, 'read' | 'edit'> } {
  const sharedSourceIds: string[] = [];
  const sourceLevels: Record<string, 'read' | 'edit'> = {};
  for (const source of node.sources) {
    if (!source.shared) {
      continue;
    }
    const resolved = resolveSourceId(source, context);
    if (resolved === null) {
      context.warnings.push(
        `Source "${source.name ?? source.id}" was not found for "${path}"; the agent was created without it.`,
      );
      continue;
    }
    sharedSourceIds.push(resolved);
    if (source.level !== undefined) {
      sourceLevels[resolved] = source.level;
    }
  }
  return { sharedSourceIds, sourceLevels };
}

export function resolveSourceId(
  source: Pick<AgentBundleSource, 'id' | 'name'>,
  context: ImportContext,
): string | null {
  if (context.sources.some((item) => item.id === source.id)) {
    return source.id;
  }
  if (source.name === null) {
    return null;
  }
  const matches = context.sources.filter((item) => item.name === source.name);
  return matches.length === 1 ? (matches[0]?.id ?? null) : null;
}

function resolveDefaultModeId(
  node: AgentBundleAgent,
  path: string,
  context: ImportContext,
): string | null {
  const modeId = node.defaultModeId ?? null;
  if (modeId === null || modeId === DEFAULT_MODE_ID) {
    return modeId;
  }
  if (localModeIdsOfBundleNode(node).has(modeId) || context.modeIds.has(modeId)) {
    return modeId;
  }
  context.warnings.push(
    `Mode preset "${modeId}" was not found for "${path}"; the agent falls back to the default mode.`,
  );
  return null;
}

function resolveExecutionProfileId(
  node: AgentBundleAgent,
  path: string,
  context: ImportContext,
): string | null {
  const ref = node.executionProfile;
  if (!ref) {
    return null;
  }
  if (context.profiles.some((profile) => profile.id === ref.id)) {
    return ref.id;
  }
  if (ref.name !== null) {
    const matches = context.profiles.filter((profile) => profile.name === ref.name);
    if (matches.length === 1) {
      return matches[0]?.id ?? null;
    }
  }
  context.warnings.push(
    `Execution profile "${ref.name ?? ref.id}" was not found for "${path}"; local execution is used.`,
  );
  return null;
}

function resolveDepartmentId(
  node: AgentBundleAgent,
  path: string,
  context: ImportContext,
): string | null {
  const name = node.departmentName?.trim();
  if (!name) {
    return null;
  }
  const wanted = name.toLowerCase();
  const found = context.departments.find((item) => item.name.toLowerCase() === wanted);
  if (found === undefined) {
    context.warnings.push(`Primary unit "${name}" was not found for "${path}".`);
    return null;
  }
  return found.id;
}

async function resolveWorkspaceRef(input: {
  node: AgentBundleAgent;
  path: string;
  context: ImportContext;
  workspace: WorkspaceDeps;
}): Promise<WorkspaceRef | null> {
  const ref = input.node.defaultWorkspaceRef ?? null;
  if (ref === null || ref.kind === 'inherit' || ref.kind === 'worktree') {
    return null;
  }
  if (ref.kind === 'thread') {
    return ref;
  }
  if (ref.kind === 'folder') {
    try {
      return await validateAgentWorkspaceRef(
        {
          orgId: input.context.orgId,
          sources: input.workspace.sources,
          layout: input.workspace.layout,
          localHostId: input.workspace.machine.get().id,
        },
        ref,
      );
    } catch (error) {
      input.context.warnings.push(
        `Workspace folder "${ref.path}" cannot be used for "${input.path}": ${error instanceof Error ? error.message : String(error)}.`,
      );
      return null;
    }
  }
  const sourceEntry = input.node.sources.find((source) => source.id === ref.sourceId);
  const resolvedSourceId =
    resolveSourceId(sourceEntry ?? { id: ref.sourceId, name: null }, input.context) ??
    resolveSourceId({ id: ref.sourceId, name: null }, input.context);
  if (resolvedSourceId === null) {
    input.context.warnings.push(
      `Workspace source "${sourceEntry?.name ?? ref.sourceId}" was not found for "${input.path}".`,
    );
    return null;
  }
  return {
    kind: 'source',
    sourceId: resolvedSourceId,
    ...(ref.subpath !== undefined ? { subpath: ref.subpath } : {}),
  };
}

export function remapHooks(
  node: AgentBundleAgent,
  path: string,
  createdAgentId: string,
  sourceToNewId: ReadonlyMap<string, string>,
  warnings: string[],
): AgentHook[] {
  const hooks: AgentHook[] = [];
  for (const hook of node.hooks) {
    if (hook.handler.type !== 'agent') {
      hooks.push(hook);
      continue;
    }
    const originalId = hook.handler.agentId ?? '';
    const mapped = sourceToNewId.get(originalId);
    if (mapped === undefined || mapped === createdAgentId) {
      warnings.push(
        `Hook "${hook.id ?? hook.event}" on "${path}" references unavailable agent ${originalId}; it was dropped.`,
      );
      continue;
    }
    hooks.push({ ...hook, handler: { ...hook.handler, agentId: mapped } });
  }
  return hooks;
}
