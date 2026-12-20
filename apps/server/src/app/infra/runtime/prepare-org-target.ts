import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { RunEnvironment } from '@harnesys/contracts';
import type { CapabilityScope, RunTarget } from 'harnesys';
import { runModeOf } from '../../application/threads/thread.helpers.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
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
import { isHiddenThreadKind, type ThreadRecord } from '../../domain/thread/thread.ts';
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
import {
  presetLookup,
  runAgentDef,
  runModeCapability,
  runPermissions,
} from './prepare-org-target.presets.ts';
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
  const agent = await requireAgent(deps, agentId);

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

interface WorkflowStepThreadPolicy {
  tools?: string[];
  disabledTools?: string[];
  allowedPacks?: string[];
  permissions?: Record<string, 'allow' | 'ask' | 'deny'>;
}

function workflowStepPolicyOf(thread: ThreadRecord): WorkflowStepThreadPolicy | undefined {
  if (!isHiddenThreadKind(thread.kind)) {
    return undefined;
  }
  const raw = thread.metadata.workflowStep;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const rec = raw as Record<string, unknown>;
  const policy: WorkflowStepThreadPolicy = {};
  const stringsOf = (value: unknown): string[] | undefined =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : undefined;
  const tools = stringsOf(rec.tools);
  if (tools !== undefined) {
    policy.tools = tools;
  }
  const disabledTools = stringsOf(rec.disabledTools);
  if (disabledTools !== undefined) {
    policy.disabledTools = disabledTools;
  }
  const allowedPacks = stringsOf(rec.allowedPacks);
  if (allowedPacks !== undefined) {
    policy.allowedPacks = allowedPacks;
  }
  const caps = rec.capabilities;
  if (caps && typeof caps === 'object' && !Array.isArray(caps)) {
    const capRec = caps as Record<string, unknown>;
    const capTools = stringsOf(capRec.tools);
    if (capTools !== undefined) {
      policy.tools =
        policy.tools === undefined
          ? capTools
          : policy.tools.filter((name) => capTools.includes(name));
    }
    const capDisabled = stringsOf(capRec.disabledTools);
    if (capDisabled !== undefined) {
      policy.disabledTools = [...new Set([...(policy.disabledTools ?? []), ...capDisabled])];
    }
    const capPacks = stringsOf(capRec.packs) ?? stringsOf(capRec.allowedPacks);
    if (capPacks !== undefined) {
      policy.allowedPacks =
        policy.allowedPacks === undefined
          ? capPacks
          : policy.allowedPacks.filter((name) => capPacks.includes(name));
    }
    const capPermissions = capRec.permissions;
    if (capPermissions && typeof capPermissions === 'object' && !Array.isArray(capPermissions)) {
      const merged: Record<string, 'allow' | 'ask' | 'deny'> = { ...(policy.permissions ?? {}) };
      for (const [op, gate] of Object.entries(capPermissions as Record<string, unknown>)) {
        if (gate === 'allow' || gate === 'ask' || gate === 'deny') {
          merged[op] = gate;
        }
      }
      if (Object.keys(merged).length > 0) {
        policy.permissions = merged;
      }
    }
  }
  const permissions = rec.permissions;
  if (permissions && typeof permissions === 'object' && !Array.isArray(permissions)) {
    const out: Record<string, 'allow' | 'ask' | 'deny'> = {};
    for (const [op, gate] of Object.entries(permissions as Record<string, unknown>)) {
      if (gate === 'allow' || gate === 'ask' || gate === 'deny') {
        out[op] = gate;
      }
    }
    if (Object.keys(out).length > 0) {
      policy.permissions = out;
    }
  }
  return policy;
}

function applyWorkflowStepThreadPolicy(
  agentDef: Awaited<ReturnType<typeof runAgentDef>>,
  thread: ThreadRecord,
): {
  agentDef: Awaited<ReturnType<typeof runAgentDef>>;
  permissions?: Record<string, 'allow' | 'ask' | 'deny'>;
} {
  const policy = workflowStepPolicyOf(thread);
  if (policy === undefined) {
    return { agentDef };
  }
  let next = agentDef;
  if (policy.tools !== undefined) {
    const requested = new Set(policy.tools);
    next = {
      ...next,
      tools:
        next.tools === undefined
          ? policy.tools
          : next.tools.filter((name) => requested.has(name)),
    };
  }
  if (policy.disabledTools !== undefined && policy.disabledTools.length > 0) {
    next = {
      ...next,
      disallowedTools: [...new Set([...(next.disallowedTools ?? []), ...policy.disabledTools])],
    };
  }
  if (policy.allowedPacks !== undefined) {
    const allowed = new Set(policy.allowedPacks);
    const packs = next.packs ? { ...next.packs } : undefined;
    const declarations = next.packDeclarations ? { ...next.packDeclarations } : undefined;
    for (const name of Object.keys(packs ?? {})) {
      if (!allowed.has(name)) {
        (packs as Record<string, unknown>)[name] = null;
      }
    }
    for (const name of Object.keys(declarations ?? {})) {
      if (!allowed.has(name)) {
        (declarations as Record<string, unknown>)[name] = null;
      }
    }
    next = {
      ...next,
      ...(packs !== undefined ? { packs } : {}),
      ...(declarations !== undefined ? { packDeclarations: declarations } : {}),
    };
  }
  return { agentDef: next, ...(policy.permissions ? { permissions: policy.permissions } : {}) };
}

function narrowPermissions(
  base: Record<string, 'allow' | 'ask' | 'deny'>,
  requested: Record<string, 'allow' | 'ask' | 'deny'>,
): Record<string, 'allow' | 'ask' | 'deny'> {
  const severity = { allow: 0, ask: 1, deny: 2 } as const;
  const out = { ...base };
  for (const [op, gate] of Object.entries(requested)) {
    const current = out[op] ?? 'ask';
    out[op] = severity[gate] >= severity[current] ? gate : current;
  }
  return out;
}
