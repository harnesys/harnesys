import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentSourceLevel, RunEnvironment } from '@harnesys/contracts';
import type { CapabilityScope, RunTarget } from 'harnesys';
import { runModeOf } from '../../application/threads/thread.helpers.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { delegatedSourceGrants } from '../../domain/file-access/delegated-source-grants.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';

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
import { resolveContextFiles } from './context-files-note.ts';
import { groupChannelFacts, groupChannelPrompt } from './group-note.ts';
import { resolveModeSource } from './mode-source.ts';
import { delegationOf } from './org-runtime-delegate-report.ts';
import {
  presetLookup,
  runAgentDef,
  runModeCapability,
  runPermissions,
} from './prepare-org-target.presets.ts';
import {
  applyWorkflowStepThreadPolicy,
  narrowPermissions,
} from './prepare-org-target.workflow-policy.ts';
import { isDirectory, requireAgent } from './prepare-org-target-parts.ts';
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

export function scopeOf(orgId: string, target: RunTarget, hostId: string): CapabilityScope {
  const fromTarget = target.scope;
  if (fromTarget && typeof fromTarget === 'object') {
    return { ...(fromTarget as CapabilityScope), hostId };
  }
  return {
    orgId,
    agentId: target.agent.id,
    hostId,
    sourceIds: [],
    threadId: target.state.sessionId,
  };
}

function primaryMaterialOf(
  primary: Awaited<ReturnType<typeof resolveRuntimePrimary>>,
  environment: RunEnvironment | undefined,
): { directory: string; kind: typeof primary.primaryKind; primaryAllows?: boolean } {
  const primaryAllows = environment?.primaryAllows;
  return {
    directory: primary.primaryDirectory,
    kind: primary.primaryKind,
    ...(primaryAllows === undefined ? {} : { primaryAllows }),
  };
}

function assertPrimaryDirectory(
  primary: Awaited<ReturnType<typeof resolveRuntimePrimary>>,
  hostId: string,
): void {
  if (primary.primaryKind === 'directory' && !isDirectory(primary.primaryDirectory)) {
    throw new ThreadValidationException(
      `run directory not found on host ${hostId}: ${primary.primaryDirectory}`,
    );
  }
}

function ensureSubpathDirectory(
  primary: Awaited<ReturnType<typeof resolveRuntimePrimary>>,
  environment: RunEnvironment | undefined,
): void {
  if (
    environment?.subpath !== undefined &&
    (primary.primaryKind === 'source' || primary.primaryKind === 'worktree')
  ) {
    mkdirSync(primary.primaryDirectory, { recursive: true });
  }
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
  const record = await requireAgent(deps, agentId);
  const agent = await agentForRun(deps, thread, record);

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
  assertPrimaryDirectory(primary, hostId);
  ensureSubpathDirectory(primary, options?.environment);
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
    hostId,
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
    primary: primaryMaterialOf(primary, options?.environment),
    ...(primary.activeWorktree !== undefined ? { worktree: primary.activeWorktree } : {}),
    ...(primarySource !== undefined ? { primarySource } : {}),
    sharedSources: await sharedSourcesOf({ orgId: deps.orgId, sources: deps.sources }, agent),
  });
  const channelNote = channelNoteOf(thread, options?.groupMembers);
  const channelFacts = channelFactsOf(thread, options?.groupHistory);
  const context = resolveContextFiles(thread.policy, primary.primaryDirectory);
  const activeMode = resolveModeSource({
    runMode: options?.mode,
    threadMode: runModeOf(thread),
    agentDefaultModeId: agent.defaultModeId,
  });
  // runModeCapability applies the agent default itself; only run/thread layers are passed down.
  const modeId =
    activeMode.source === 'agent-default' ? undefined : (activeMode.modeId ?? undefined);
  const presetOf = presetLookup(deps);
  const baseDef = await runAgentDef(agent, modeId, presetOf);
  const narrowed = applyWorkflowStepThreadPolicy(baseDef, thread);
  const basePermissions = await runPermissions(agent, modeId, presetOf);
  return {
    agent,
    agentDef: narrowed.agentDef,
    mode: await runModeCapability(agent, modeId, presetOf),
    ...(activeMode.source === 'none' ? {} : { modeSource: activeMode.source }),
    permissions: narrowed.permissions
      ? narrowPermissions(basePermissions, narrowed.permissions)
      : basePermissions,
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

async function agentForRun(
  deps: PrepareOrgTargetDeps,
  thread: ThreadRecord,
  agent: AgentRecord,
): Promise<AgentRecord> {
  const delegation = delegationOf(thread);
  if (delegation === null) {
    return agent;
  }
  const parent = await deps.agents.findById(deps.orgId, delegation.parentAgentId);
  if (parent === undefined) {
    return agent;
  }
  const grants = delegatedSourceGrants(
    { sourceIds: parent.sharedSourceIds, sourceLevels: parent.sourceLevels },
    { sourceIds: agent.sharedSourceIds, sourceLevels: agent.sourceLevels },
  );
  if (!grants.ok) {
    return agent;
  }
  const shared = withOwnSources(agent, grants);
  if (sameSourceGrants(agent, shared)) {
    return agent;
  }
  return { ...agent, ...shared };
}

function withOwnSources(
  agent: AgentRecord,
  grants: { sourceIds: string[]; sourceLevels: Record<string, AgentSourceLevel> },
): { sharedSourceIds: string[]; sourceLevels: Record<string, AgentSourceLevel> } {
  const sourceLevels = { ...grants.sourceLevels };
  const sharedSourceIds = [...grants.sourceIds];
  for (const id of agent.sharedSourceIds) {
    if (sharedSourceIds.includes(id)) {
      continue;
    }
    sharedSourceIds.push(id);
    sourceLevels[id] = agent.sourceLevels[id] ?? 'edit';
  }
  return { sharedSourceIds, sourceLevels };
}

function sameSourceGrants(
  agent: AgentRecord,
  shared: { sharedSourceIds: string[]; sourceLevels: Record<string, AgentSourceLevel> },
): boolean {
  if (agent.sharedSourceIds.length !== shared.sharedSourceIds.length) {
    return false;
  }
  for (let i = 0; i < shared.sharedSourceIds.length; i += 1) {
    if (agent.sharedSourceIds[i] !== shared.sharedSourceIds[i]) {
      return false;
    }
  }
  const left = Object.entries(agent.sourceLevels);
  const right = Object.entries(shared.sourceLevels);
  if (left.length !== right.length) {
    return false;
  }
  return left.every(([id, level]) => shared.sourceLevels[id] === level);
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
    name: record?.name ?? 'Unavailable',
    kind: record?.vcs != null ? 'git' : 'folder',
  };
}
