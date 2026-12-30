import type { AgentSourceLevel } from '@harnesys/contracts';
import {
  type AgentDefinition,
  type AgentsResolve,
  type AutoModePort,
  type CapabilityScope,
  type CapabilitySet,
  CONSOLE_LOGGER,
  createRunClaimer,
  createRunEngine,
  createRuntime,
  createToolRegistry,
  type DelegatedAccessResolver,
  type FileAccessPolicy,
  type InMemoryRunEventStore,
  type InMemoryRunLifecycleStore,
  InMemoryRuntimeState,
  type LlmNoteProvider,
  type ModelsPort,
  type PackRegistration,
  type PathsConfig,
  type PermissionMap,
  type ProcessJobTarget,
  type RunClaimer,
  type RunEngine,
  type RunEventFeed,
  type RuntimeHandle,
  resolveAgentIdentity,
  type SkillRegistry,
  type ToolDefinition,
} from 'harnesys';
import type { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import type { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { createDelegatedAccessResolver } from '../runtime/delegated-run-access.ts';
import { runInHostToolScope } from '../runtime/host-tool-scope.ts';
import type { OrgPluginWiring } from '../runtime/org-plugin-wiring.ts';
import { runTargetFileAccess } from '../runtime/org-runtime-file-access.ts';
import {
  placedAutoModePort,
  placedRunNotes,
  type WorkExecutorDeps,
} from './work-executor.compose.ts';
import type { prepareWorkerTarget } from './work-executor.util.ts';

interface PlacedClaimerInput {
  lifecycle: InMemoryRunLifecycleStore;
  engine: RunEngine;
  instanceId: string;
  state: InMemoryRuntimeState;
  agentDef: AgentDefinition;
  permissions: PermissionMap;
  paths: PathsConfig;
  cwd: string;
  autoMode?: AutoModePort;
  packRegistrations: PackRegistration[];
  skills?: SkillRegistry;
  plugin?: OrgPluginWiring;
  scope: CapabilityScope;
  capabilitySet: CapabilitySet;
  fileAccess?: FileAccessPolicy;
  delegatedAccessFor?: DelegatedAccessResolver;
  notes?: LlmNoteProvider[];
  process?: ProcessJobTarget;
  pathDirs?: string[];
  env?: Record<string, string>;
}

export interface PlacedRunStack {
  claimer: RunClaimer;
  engine: RunEngine;
  runtime: Pick<RuntimeHandle, 'close' | 'session'>;
  state: InMemoryRuntimeState;
}

interface PlacedRunStackInput {
  deps: WorkExecutorDeps;
  orgId: string;
  agentId: string;
  agentName?: string;
  userId?: string;
  agentSources: { sharedSourceIds: string[]; sourceLevels: Record<string, AgentSourceLevel> };
  threadId: string;
  agentDef: AgentDefinition;
  prepared: Awaited<ReturnType<typeof prepareWorkerTarget>>;
  modelsPort: ModelsPort;
  secrets?: SecretStorePort;
  agentsResolve: AgentsResolve;
  packRegistrations: PackRegistration[];
  lifecycle: InMemoryRunLifecycleStore;
  events: InMemoryRunEventStore;
  feed: RunEventFeed;
  instanceId: string;

  state?: InMemoryRuntimeState;
  plugin?: OrgPluginWiring;
  skills?: SkillRegistry;
  process?: ProcessJobTarget;
}

export async function createPlacedRunStack(input: PlacedRunStackInput): Promise<PlacedRunStack> {
  const { deps, prepared, plugin, skills } = input;
  const state = input.state ?? new InMemoryRuntimeState(input.threadId);
  const { fileAccess, delegatedAccessFor } = await placedAccessOf(deps, input, prepared);
  const modelGate = deps.modelGateFactory?.forOrg(input.orgId);
  const engine = createRunEngine({
    lifecycle: input.lifecycle,
    events: input.events,
    instanceId: input.instanceId,
    live: (threadId, runId, events) => input.feed.publish(threadId, runId, events),
    models: input.modelsPort,
    toolRegistry: plugin !== undefined ? plugin.makeRegistry() : createToolRegistry([]),
    ...(skills !== undefined ? { skills } : {}),
    toolMessages: 'ordered',
    agents: input.agentsResolve,
    packRegistrations: input.packRegistrations,
    ...(modelGate === undefined ? {} : { modelGate }),
    logger: CONSOLE_LOGGER,
  });
  const scope: CapabilityScope = {
    orgId: input.orgId,
    agentId: input.agentId,
    hostId: deps.machineConfig.get().id,
    sourceIds: [],
    threadId: input.threadId,
    ...(input.agentName !== undefined ? { agentName: input.agentName } : {}),
    ...(input.userId !== undefined ? { userId: input.userId } : {}),
  };
  const settings =
    deps.orgSettings === undefined ? undefined : await deps.orgSettings.load(input.orgId);
  const capabilitySet = runInHostToolScope(scope, () =>
    placedCapabilitySet(input, prepared.permissions, settings),
  );
  const notes = placedRunNotes(deps, input.orgId);
  const autoMode = placedAutoModePort(deps, input, modelGate);
  const claimer = createPlacedClaimer({
    lifecycle: input.lifecycle,
    engine,
    instanceId: input.instanceId,
    state,
    agentDef: input.agentDef,
    permissions: prepared.permissions,
    paths: prepared.paths,
    cwd: prepared.paths.cwd,
    ...(autoMode === undefined ? {} : { autoMode }),
    packRegistrations: input.packRegistrations,
    ...(skills !== undefined ? { skills } : {}),
    ...(plugin !== undefined ? { plugin } : {}),
    scope,
    capabilitySet,
    ...(fileAccess !== undefined ? { fileAccess } : {}),
    ...(delegatedAccessFor !== undefined ? { delegatedAccessFor } : {}),
    ...(notes.length > 0 ? { notes } : {}),
    ...(input.process !== undefined ? { process: input.process } : {}),
    ...toolchainPlacedEnv(deps, input.orgId),
  });
  const createRt = deps.createRuntimeImpl ?? createRuntime;
  const runtime = await createRt({
    models: input.modelsPort,
    agents: input.agentsResolve,
    lifecycle: input.lifecycle,
    events: input.events,
    feed: input.feed,
    claimer,
    instanceId: input.instanceId,
    packs: input.packRegistrations,
    toolMessages: 'ordered',
    logger: CONSOLE_LOGGER,
  });
  return { claimer, engine, runtime, state };
}

function placedCapabilitySet(
  input: PlacedRunStackInput,
  permissions: PermissionMap,
  settings:
    | {
        skillsPolicy: 'open' | 'restricted';
        skillsEnabled: boolean;
      }
    | undefined,
): CapabilitySet {
  const identity = resolveAgentIdentity(input.agentDef, {
    baseRegistry: input.plugin?.makeRegistry() ?? new Map<string, ToolDefinition>(),
    registrations: input.packRegistrations,
    ...(input.skills !== undefined ? { fsSkills: input.skills } : {}),
    permissions,
    logger: CONSOLE_LOGGER,
    ...(settings === undefined
      ? {}
      : {
          skillsPolicy: settings.skillsPolicy,
          skillsEnabled: settings.skillsEnabled,
        }),
  });
  return identity.capabilitySet;
}

function toolchainPlacedEnv(
  deps: WorkExecutorDeps,
  orgId: string,
): { pathDirs?: string[]; env?: Record<string, string> } {
  if (deps.toolchain === undefined || process.platform === 'win32') {
    return {};
  }
  const resolution = deps.toolchain.resolve(orgId);
  return {
    ...(resolution.dirs.length === 0 ? {} : { pathDirs: resolution.dirs }),
    ...(resolution.shell === undefined ? {} : { env: { SHELL: resolution.shell } }),
  };
}

function placedTargetOf(input: PlacedClaimerInput) {
  return {
    state: input.state,
    agent: input.agentDef,
    permissions: input.permissions,
    paths: input.paths,
    packs: input.packRegistrations,
    ...(input.skills !== undefined ? { skills: input.skills } : {}),
    ...(input.plugin !== undefined
      ? {
          hooks: input.plugin.view.hooksFor(input.agentDef, input.cwd),
          binDirs: input.plugin.view.binDirsFor(input.agentDef),
        }
      : {}),
    scope: input.scope,
    capabilitySet: input.capabilitySet,
    ...(input.autoMode === undefined ? {} : { autoMode: input.autoMode }),
    ...(input.fileAccess ? { fileAccess: input.fileAccess } : {}),
    ...(input.delegatedAccessFor ? { delegatedAccessFor: input.delegatedAccessFor } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    ...(input.process ? { process: input.process } : {}),
    ...(input.pathDirs === undefined ? {} : { pathDirs: input.pathDirs }),
    ...(input.env === undefined ? {} : { env: input.env }),
  };
}

function createPlacedClaimer(input: PlacedClaimerInput): RunClaimer {
  return createRunClaimer({
    lifecycle: input.lifecycle,
    engine: input.engine,
    instanceId: input.instanceId,
    withScope: (target, execute) =>
      runInHostToolScope((target.scope as CapabilityScope | undefined) ?? input.scope, execute),
    targets: {
      resolve: async () => placedTargetOf(input),
    },
  });
}

interface PlacedAccessTargetRef {
  agent: {
    id: string;
    sharedSourceIds: string[];
    sourceLevels: Record<string, AgentSourceLevel>;
  };
  paths: { cwd: string; threadDir: string };
  runtime: {
    hostId: string;
    primaryDirectory: string;
    primaryKind: 'thread' | 'directory' | 'worktree' | 'source';
    primaryAllows?: boolean;
  };
}

async function placedAccessOf(
  deps: WorkExecutorDeps,
  input: PlacedRunStackInput,
  prepared: Awaited<ReturnType<typeof prepareWorkerTarget>>,
): Promise<{
  fileAccess?: FileAccessPolicy;
  delegatedAccessFor?: DelegatedAccessResolver;
}> {
  const { fileRules } = deps;
  const targetRef: PlacedAccessTargetRef = {
    agent: {
      id: input.agentId,
      sharedSourceIds: input.agentSources.sharedSourceIds,
      sourceLevels: input.agentSources.sourceLevels,
    },
    paths: { cwd: prepared.paths.cwd, threadDir: prepared.paths.threadDir },
    runtime: {
      hostId: deps.machineConfig.get().id,
      primaryDirectory: prepared.paths.cwd,
      primaryKind: prepared.primaryKind,
      ...(prepared.primaryAllows === undefined ? {} : { primaryAllows: prepared.primaryAllows }),
    },
  };
  if (fileRules === undefined) {
    return {};
  }
  const fileAccess = await runTargetFileAccess(
    {
      orgId: input.orgId,
      fileRules,
      sources: deps.sources,
      sourceLocation: deps.sourceLocation,
    },
    targetRef,
  );
  return {
    fileAccess,
    delegatedAccessFor: delegatedAccessForOf(deps, input.orgId, {
      fileRules,
      targetRef,
      fileAccess,
      process: input.process,
    }),
  };
}

function delegatedAccessForOf(
  deps: WorkExecutorDeps,
  orgId: string,
  access: {
    fileRules: FileAccessRulePort;
    targetRef: PlacedAccessTargetRef;
    fileAccess: FileAccessPolicy;
    process: ProcessJobTarget | undefined;
  },
): DelegatedAccessResolver {
  return createDelegatedAccessResolver(
    {
      orgId,
      agents: deps.agents,
      sources: deps.sources,
      sourceLocation: deps.sourceLocation,
      fileRules: access.fileRules,
      layout: deps.layout,
      machineConfig: deps.machineConfig,
    },
    {
      agent: access.targetRef.agent,
      paths: access.targetRef.paths,
      fileAccess: access.fileAccess,
      ...(access.process !== undefined ? { process: access.process } : {}),
    },
  );
}
