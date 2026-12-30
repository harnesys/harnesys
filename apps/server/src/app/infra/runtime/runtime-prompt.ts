import type { RunEnvironment, SandboxPolicy, ThreadKind } from '@harnesys/contracts';
import type {
  RuntimePromptContainer,
  RuntimePromptDockerStatus,
  RuntimePromptHost,
  RuntimePromptInfo,
  RuntimePromptOsSandbox,
  RuntimePromptPrimarySource,
  RuntimePromptSource,
  RuntimePromptWorktree,
} from 'harnesys';
import type { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import {
  type SourceIndexState,
  sourceIndexStateOf,
} from '../../domain/knowledge/index-state-summary.ts';
import { KnowledgeStorePort } from '../../domain/knowledge/knowledge-store.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import type { PrimarySourceRef } from '../../domain/thread/thread-runtime-context.ts';
import { detectLocalHost, type LocalHostFacts } from './host-facts.ts';

interface PreparedPromptTarget {
  agent: { id: string; sharedSourceIds: string[] };
  thread?: { id: string; kind: ThreadKind };
  runtime: {
    hostId: string;
    primaryDirectory: string;
    primaryKind: 'thread' | 'directory' | 'worktree' | 'source';
    threadDir: string;
    activeWorktree?: { worktreeId: string; sourceId: string; root: string };
    primarySource?: PrimarySourceRef;
  };
}

export interface RuntimePromptDeps {
  orgId: string;
  machineConfig: MachineConfigPort;
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  knowledge?: { store: KnowledgeStorePort };
  worktrees?: RepositoryWorktreePort;
  nodes?: NodeRepository;
}

export async function runRuntimePromptInfo(
  deps: RuntimePromptDeps,
  prepared: PreparedPromptTarget,
  environment?: RunEnvironment,
  container?: RuntimePromptContainer,
): Promise<RuntimePromptInfo> {
  const worktree = await worktreeOf(deps, prepared);
  const primarySource = await primarySourceOf(deps, prepared, environment);
  const remoteHost =
    prepared.runtime.hostId === deps.machineConfig.get().id ? undefined : prepared.runtime.hostId;
  const osSandbox = osSandboxPromptOf(environment);
  return {
    hostName: deps.machineConfig.get().name,
    environment: isContainerEnvironment(environment) ? 'container' : 'host',
    primaryDirectory: prepared.runtime.primaryDirectory,
    primaryKind: prepared.runtime.primaryKind,
    threadDir: prepared.runtime.threadDir,
    sharedSources: await promptSourcesOf(deps, prepared),
    host: await hostOf(deps, container, remoteHost, isContainerEnvironment(environment)),
    ...(prepared.thread ? { thread: prepared.thread } : {}),
    ...(worktree ? { worktree } : {}),
    ...(primarySource ? { primarySource } : {}),
    ...(osSandbox !== undefined ? { osSandbox } : {}),
  };
}

export function withOsSandboxPrompt(
  runtime: RuntimePromptInfo,
  policy: SandboxPolicy | undefined,
): RuntimePromptInfo {
  const osSandbox = osSandboxPromptFromPolicy(policy);
  if (osSandbox === undefined) {
    if (runtime.osSandbox === undefined) {
      return runtime;
    }
    const { osSandbox: _drop, ...rest } = runtime;
    return rest;
  }
  return { ...runtime, osSandbox };
}

function osSandboxPromptOf(environment?: RunEnvironment): RuntimePromptOsSandbox | undefined {
  if (environment?.isolation?.mode !== 'host') {
    return undefined;
  }
  return osSandboxPromptFromPolicy(environment.isolation.sandboxPolicy);
}

function osSandboxPromptFromPolicy(
  policy: SandboxPolicy | undefined,
): RuntimePromptOsSandbox | undefined {
  if (policy?.mode !== 'os') {
    return undefined;
  }
  return { network: policy.network === 'allow' ? 'allow' : 'deny' };
}

async function hostOf(
  deps: RuntimePromptDeps,
  container: RuntimePromptContainer | undefined,
  remoteHost: string | undefined,
  isolated: boolean,
): Promise<RuntimePromptHost> {
  const local = detectLocalHost();
  return {
    os: local.os,
    arch: local.arch,
    hostname: local.hostname,
    user: local.user,
    shell: local.shell,
    addresses: local.addresses,
    desktop: local.desktop,
    docker: await dockerStatusOf(deps, isolated, container, local),
    container: container ?? null,
    remoteHost: remoteHost ?? null,
  };
}

async function dockerStatusOf(
  deps: RuntimePromptDeps,
  isolated: boolean,
  container: RuntimePromptContainer | undefined,
  local: LocalHostFacts,
): Promise<RuntimePromptDockerStatus> {
  if (isolated) {
    return 'unavailable';
  }
  if (container !== undefined) {
    return local.socketAvailable ? 'available' : 'unavailable';
  }
  const node = await deps.nodes?.findById(deps.orgId, deps.machineConfig.get().id);
  if (node?.dockerAvailable === true) {
    return 'available';
  }
  if (node?.dockerAvailable === false) {
    return 'unavailable';
  }
  return 'unknown';
}

export function isContainerEnvironment(environment?: RunEnvironment): boolean {
  return environment?.isolation?.mode === 'container';
}

async function primarySourceOf(
  deps: RuntimePromptDeps,
  prepared: PreparedPromptTarget,
  environment: RunEnvironment | undefined,
): Promise<RuntimePromptPrimarySource | undefined> {
  const ref = prepared.runtime.primarySource;
  if (prepared.runtime.primaryKind !== 'source' || !ref) {
    return undefined;
  }
  const record = await deps.sources.findById(deps.orgId, ref.sourceId);
  const branch = environment?.branch?.trim();
  return {
    name: record?.name ?? ref.name,
    kind: ref.kind,
    ...(ref.kind === 'git' && branch ? { branch } : {}),
  };
}

async function promptSourcesOf(
  deps: RuntimePromptDeps,
  prepared: PreparedPromptTarget,
): Promise<RuntimePromptSource[]> {
  const out: RuntimePromptSource[] = [];
  for (const sourceId of prepared.agent.sharedSourceIds) {
    const materialization = await deps.materializations.find(
      deps.orgId,
      sourceId,
      prepared.runtime.hostId,
    );
    if (materialization?.state !== 'ready' || !materialization.localPath) {
      continue;
    }
    const record = await deps.sources.findById(deps.orgId, sourceId);
    out.push({
      name: record?.name ?? 'Unavailable',
      path: materialization.localPath,
      description: record?.description ?? null,
      indexState: await indexStateOf(deps, sourceId),
    });
  }
  return out;
}

async function indexStateOf(deps: RuntimePromptDeps, sourceId: string): Promise<SourceIndexState> {
  const store = deps.knowledge?.store;
  if (!store) {
    return 'not-indexed';
  }
  const files = await store.countFilesByStatus(deps.orgId, sourceId);
  const settings = await store.getSettings(deps.orgId, sourceId);
  const index = await store.getIndexState(deps.orgId, sourceId);
  return sourceIndexStateOf({
    entireSource: settings.entireSource,
    indexed: files.indexed,
    pending: files.pending,
    total: index.total,
    running: index.status === 'running',
  });
}

async function worktreeOf(
  deps: RuntimePromptDeps,
  prepared: PreparedPromptTarget,
): Promise<RuntimePromptWorktree | undefined> {
  const ref = prepared.runtime.activeWorktree;
  if (!ref) {
    return undefined;
  }
  const source = await deps.sources.findById(deps.orgId, ref.sourceId);
  const worktree = await deps.worktrees?.findById(deps.orgId, ref.worktreeId);
  return {
    repository: source?.vcs?.remoteUrl ?? source?.name ?? ref.root,
    branch: worktree?.branch ?? source?.vcs?.defaultBranch ?? '',
    path: ref.root,
  };
}
