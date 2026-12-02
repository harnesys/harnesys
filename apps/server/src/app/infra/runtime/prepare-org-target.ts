import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { RunEnvironment } from '@harnesys/contracts';
import { type AgentMode, DEFAULT_MODE_ID } from '@harnesys/studio-shared';
import type {
  AgentDefinition,
  CapabilityScope,
  ModeCapabilityFields,
  PackAssignment,
  PermissionMap,
  RunTarget,
} from 'harnesys';
import { intersectPermissions } from 'harnesys';
import { runModeOf } from '../../application/threads/thread.helpers.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import type { ModePresetRecord } from '../../domain/mode-presets/mode-preset.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import {
  mergeShellAssignment,
  rawShellAssignment,
  shellSpecBaseOf,
} from '../../domain/mode-presets/preset-shell-merge.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import {
  type GroupChannelMember,
  type PrepareTargetOptions,
  resolveRuntimePrimary,
  sharedSourcesOf,
} from '../../domain/thread/prepare-runtime-input.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import type { GroupHistoryCoverage } from '../../domain/thread/thread-policy.ts';
import { allowsMentions, historyLastOf, historyModeOf } from '../../domain/thread/thread-policy.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import {
  type PrimarySourceRef,
  threadRuntimeContextOf,
} from '../../domain/thread/thread-runtime-context.ts';
import {
  type AgentModelLookup,
  modeByIdOf,
  modesFromConfig,
  permissionsFromConfig,
  toAgentDefinition,
} from './agent-definition.mapper.ts';
import { resolveContextFiles } from './context-files-note.ts';
import { groupChannelFacts, groupChannelPrompt } from './group-note.ts';
import { isDirectory, resolveAgentAndModel } from './prepare-org-target-parts.ts';
import { type TargetCache, targetCacheKey } from './target-cache.ts';

export interface PrepareOrgTargetDeps {
  orgId: string;
  layout: HostFsLayoutPort;
  machineConfig: MachineConfigPort;
  threads: ThreadRepositoryPort;
  agents: AgentRegistryPort;
  modes: ModePresetRegistryPort;
  sources: SourceRegistryPort;
  sourceLocation: SourceLocationPort;
  providers: LlmProviderPort;
  models: LlmModelPort;
}

export type { TargetCache } from './target-cache.ts';
export { cachedTargetOf, targetCacheKey } from './target-cache.ts';

export interface PreparedPaths {
  allow: string[];
  write: string[];
  cwd: string;
  threadDir: string;
}

export type { PrepareTargetOptions };

export function runtimeOptionsOf(
  environment?: RunEnvironment,
  mode?: string,
  groupHistory?: GroupHistoryCoverage,
  groupMembers?: GroupChannelMember[],
): PrepareTargetOptions {
  return { environment, mode, groupHistory, groupMembers };
}

export function definitionOf(deps: PrepareOrgTargetDeps, agent: AgentRecord) {
  const model = deps.models.findById(deps.orgId, agent.modelId);
  const provider = model ? deps.providers.findById(deps.orgId, model.providerId) : undefined;
  return toAgentDefinition(agent, { model, provider });
}

export function scopeOf(orgId: string, target: RunTarget): CapabilityScope {
  const fromTarget = target.scope;
  if (fromTarget && typeof fromTarget === 'object') {
    return fromTarget as CapabilityScope;
  }
  return {
    orgId,
    agentId: target.agent.id,
    sourceIds: [],
    threadId: target.state.sessionId,
  };
}

export async function prepareTarget(
  deps: PrepareOrgTargetDeps,
  threadId: string,
  agentId: string,
  cache: TargetCache,
  options?: PrepareTargetOptions,
) {
  const thread = await deps.threads.findById(deps.orgId, threadId);
  if (!thread) {
    return null;
  }
  const { agent, model, provider } = resolveAgentAndModel(deps, agentId);

  const hostId = deps.machineConfig.get().id;
  const primary = await resolveRuntimePrimary(
    {
      orgId: deps.orgId,
      threadId,
      layout: deps.layout,
      localHostId: hostId,
      sourceLocation: deps.sourceLocation,
    },
    options,
  );
  if (primary.primaryKind === 'directory' && !isDirectory(primary.primaryDirectory)) {
    throw new ThreadValidationException(
      `run directory not found on host ${hostId}: ${primary.primaryDirectory}`,
    );
  }
  if (
    options?.environment?.subpath !== undefined &&
    (primary.primaryKind === 'source' || primary.primaryKind === 'worktree')
  ) {
    mkdirSync(primary.primaryDirectory, { recursive: true });
  }
  const threadDir = deps.layout.threadDir(deps.orgId, threadId);
  mkdirSync(threadDir, { recursive: true, mode: 0o700 });
  const paths: PreparedPaths = {
    allow: [join(threadDir, 'attachments'), primary.primaryDirectory],
    write: [primary.primaryDirectory],
    cwd: primary.primaryDirectory,
    threadDir,
  };
  cache.set(targetCacheKey(threadId, agent.id), {
    agentId: agent.id,
    pathsAllow: paths.allow,
    cwd: paths.cwd,
    runtime: options?.environment?.isolation?.mode === 'container' ? 'container' : 'host',
  });
  const scope: CapabilityScope = {
    orgId: deps.orgId,
    agentId: agent.id,
    sourceIds: agent.sharedSourceIds,
    threadId,
    ...(agent.name ? { agentName: agent.name } : {}),
  };
  const primarySource =
    primary.primarySourceId !== undefined
      ? await primarySourceRefOf(deps, primary.primarySourceId, primary.primaryDirectory)
      : undefined;
  const runtime = threadRuntimeContextOf({
    hostId,
    runtime: 'host',
    threadDir,
    primary: { directory: primary.primaryDirectory, kind: primary.primaryKind },
    ...(primary.activeWorktree !== undefined ? { worktree: primary.activeWorktree } : {}),
    ...(primarySource !== undefined ? { primarySource } : {}),
    sharedSources: await sharedSourcesOf({ orgId: deps.orgId, sources: deps.sources }, agent),
  });
  const channelNote = channelNoteOf(thread, options?.groupMembers);
  const channelFacts = channelFactsOf(thread, options?.groupHistory);
  const context = resolveContextFiles(thread.policy, primary.primaryDirectory);
  const modeId = options?.mode ?? runModeOf(thread);
  return {
    agent,
    agentDef: runAgentDef(deps, agent, modeId, { model, provider }),
    mode: runModeCapability(deps, agent, modeId),
    permissions: runPermissions(deps, agent, modeId),
    paths,
    threadDir,
    thread: { id: thread.id, kind: thread.kind },
    scope,
    runtime,
    channelNote,
    channelFacts,
    ...(context.note ? { contextNote: context.note } : {}),
    contextEntries: context.entries,
  };
}

function channelNoteOf(
  thread: ThreadRecord,
  groupMembers: GroupChannelMember[] | undefined,
): string | undefined {
  if (thread.kind !== 'group') {
    return undefined;
  }
  const allowMentions = allowsMentions(thread.policy);
  return groupChannelPrompt({ members: groupMembers ?? [], allowMentions });
}

function channelFactsOf(
  thread: ThreadRecord,
  groupHistory: GroupHistoryCoverage | undefined,
): string | undefined {
  if (thread.kind !== 'group') {
    return undefined;
  }
  return groupChannelFacts({
    mode: historyModeOf(thread.policy, thread.kind),
    historyLast: historyLastOf(thread.policy),
    total: thread.conversationCount,
    ...(groupHistory !== undefined ? { coverage: groupHistory } : {}),
  });
}

async function primarySourceRefOf(
  deps: PrepareOrgTargetDeps,
  sourceId: string,
  root: string,
): Promise<PrimarySourceRef & { root: string }> {
  const record = await deps.sources.findById(deps.orgId, sourceId);
  return {
    sourceId,
    root,
    name: record?.name ?? sourceId,
    kind: record?.vcs != null ? 'git' : 'folder',
  };
}

function runAgentDef(
  deps: PrepareOrgTargetDeps,
  agent: AgentRecord,
  modeId: string | undefined,
  lookup: AgentModelLookup,
): AgentDefinition {
  const agentDef = toAgentDefinition(agent, lookup);
  const preset = presetOf(deps, modeId);
  if (preset) {
    mergePresetShell(agentDef, agent.config, preset);
  }
  return agentDef;
}

function presetOf(
  deps: PrepareOrgTargetDeps,
  modeId: string | undefined,
): ModePresetRecord | undefined {
  if (!modeId) {
    return undefined;
  }
  return deps.modes.findById(deps.orgId, modeId);
}

function runModeCapability(
  deps: PrepareOrgTargetDeps,
  agent: AgentRecord,
  modeId: string | undefined,
): ModeCapabilityFields | undefined {
  const effective = modeId ?? agent.defaultModeId ?? undefined;
  if (effective === undefined || effective === DEFAULT_MODE_ID) {
    return undefined;
  }
  const local = modeByIdOf(modesFromConfig(agent.config), effective);
  if (local !== undefined) {
    return capabilityFieldsOf(local);
  }
  const preset = deps.modes.findById(deps.orgId, effective);
  if (preset === undefined) {
    return undefined;
  }
  return capabilityFieldsOf({
    id: preset.id,
    name: preset.name,
    packs: preset.packs,
    disabledTools: preset.disabledTools,
    exposure: preset.exposure,
  });
}

function capabilityFieldsOf(mode: AgentMode): ModeCapabilityFields {
  const packs: Record<string, PackAssignment> = {};
  for (const [name, assignment] of Object.entries(mode.packs ?? {})) {
    if (assignment !== null && assignment !== false) {
      packs[name] = assignment;
    }
  }
  return {
    id: mode.id,
    packs,
    ...(mode.disabledTools?.length ? { disabledTools: mode.disabledTools } : {}),
    ...(mode.exposure !== undefined && Object.keys(mode.exposure).length > 0
      ? { exposure: mode.exposure }
      : {}),
  };
}

function runPermissions(
  deps: PrepareOrgTargetDeps,
  agent: AgentRecord,
  modeId: string | undefined,
): PermissionMap {
  const agentPermissions = permissionsFromConfig(agent.config) ?? {};
  const preset = presetOf(deps, modeId);
  if (!preset) {
    return agentPermissions;
  }
  return intersectPermissions(agentPermissions, modePermissionsOf(preset));
}

function modePermissionsOf(preset: ModePresetRecord): PermissionMap {
  const permissions: PermissionMap = {};
  for (const [op, gate] of Object.entries(preset.permissions)) {
    if (gate !== undefined) {
      permissions[op] = gate;
    }
  }
  return permissions;
}

function mergePresetShell(
  agentDef: AgentDefinition,
  config: Record<string, unknown>,
  preset: ModePresetRecord,
): void {
  const presetShell = preset.packs.shell;
  if (presetShell === undefined || presetShell === null || presetShell === false) {
    return;
  }
  const rawAgent = rawShellAssignment(config);
  if (rawAgent === false) {
    return;
  }
  const assignments = agentDef.packs;
  if (!assignments) {
    return;
  }
  (assignments as Record<string, unknown>).shell = mergeShellAssignment(
    rawAgent,
    shellSpecBaseOf(presetShell),
  );
}
