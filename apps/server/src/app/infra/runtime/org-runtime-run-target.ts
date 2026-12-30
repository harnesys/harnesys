// biome-ignore-all lint/style/noExcessiveLinesPerFile: run target composition root
import { type RunEnvironment, type ThreadKind } from '@harnesys/contracts';
import type {
  CapabilityScope,
  ContentGuardPort,
  ProcessJobTarget,
  RunToolControl,
  RuntimePromptContainer,
} from 'harnesys';
import {
  type AgentDefinition,
  createRunEventFeed,
  type InMemoryRuntimeState,
  type RunEventStore,
  type RunLifecycleStore,
  resolveCapabilitySet,
  type ToolDefinition,
} from 'harnesys';
import { DEFAULT_WORKSPACE_IMAGE, type RunIsolation } from '../../domain/fleet/placement.ts';
import { type AwaitGuard, createSelfAwaitGuard } from './await-signal-resolvers.ts';
import { groupHistoryCoverageOf } from './branch-state-seed.ts';
import {
  createCapabilityLiveBox,
  liveCapabilitySourceOf,
} from './capabilities/live-run-capabilities.ts';
import { composeRunSkills } from './compose-run-skills.ts';
import { createDelegatedAccessResolver } from './delegated-run-access.ts';
import { runNotesOf } from './directory-notes.ts';
import { groupMembersOf } from './group-members.ts';
import { describeRunContainer } from './host-facts.ts';
import { runInHostToolScope } from './host-tool-scope.ts';
import type { OrgPluginWiring } from './org-plugin-wiring.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { createAgentsResolve } from './org-runtime-agents.ts';
import { targetAutoMode } from './org-runtime-auto-mode.ts';
import type { CompactionChannel } from './org-runtime-compaction-channel.ts';
import { runTargetFileAccess } from './org-runtime-file-access.ts';
import { targetContentGuard } from './org-runtime-guard.ts';
import { resolveTargetHooks, targetHookReport } from './org-runtime-hooks.ts';
import {
  applyShellRulePatterns,
  runTargetPermissionGrants,
} from './org-runtime-permission-rules.ts';
import { type SteeringChannel } from './org-runtime-queue.ts';
import { environmentOf } from './org-runtime-run-environment.ts';
import { resolveRunSourceRefs } from './org-runtime-source-refs.ts';
import { runCapabilityUniverse } from './org-runtime-universe.ts';
import {
  type PrepareTargetOptions,
  prepareTarget,
  runtimeOptionsOf,
  type TargetCache,
} from './prepare-org-target.ts';
import { runRuntimePromptInfo } from './runtime-prompt.ts';
import { preparedWorkspacePathsOf, resolveProcessTarget } from './workspace-target.ts';

export interface RunTargetResolverContext {
  deps: OrgRuntimeDeps;
  agentsResolve: Awaited<ReturnType<typeof createAgentsResolve>>;
  requestedModes: Map<string, string | undefined>;
  targetCache: TargetCache;
  sessionRequested: Map<string, string[]>;
  events: RunEventStore;
  lifecycle: RunLifecycleStore;
  feed: ReturnType<typeof createRunEventFeed>;
  steering: SteeringChannel;
  compaction: CompactionChannel;
  runControl: RunToolControl;
}

export interface RunTargetSelector {
  runId?: string;
  agentId?: string;
}

function runScopeWithSelection(
  scope: CapabilityScope,
  selector?: RunTargetSelector,
): CapabilityScope {
  return selector?.runId === undefined ? scope : { ...scope, runId: selector.runId };
}

function compactionRequestOf(
  ctx: RunTargetResolverContext,
  threadId: string,
  selector: RunTargetSelector | undefined,
) {
  return selector?.runId === undefined
    ? Promise.resolve(null)
    : ctx.compaction.request(threadId, selector.runId);
}

export function createRunTargetResolver(ctx: RunTargetResolverContext) {
  return async function resolveRunTarget(
    threadId: string,
    state: InMemoryRuntimeState,
    selector?: RunTargetSelector,
  ) {
    const { deps } = ctx;
    const hostState = await deps.capabilities.current(deps.orgId);
    const { plugin } = hostState;
    const agents = await ctx.agentsResolve.refresh(plugin);
    const modeOverride = ctx.requestedModes.get(threadId);
    const agentId = await resolveAgentId(ctx, selector);
    if (agentId === undefined) {
      return null;
    }
    const environment = await environmentOf(ctx.deps, ctx.lifecycle, selector);
    const groupMembers = await groupMembersOf(deps, threadId, agentId);
    const options: PrepareTargetOptions = runtimeOptionsOf(
      environment,
      modeOverride,
      groupHistoryCoverageOf(state),
      groupMembers,
    );
    const prepared = await prepareTarget(deps, threadId, agentId, ctx.targetCache, options);
    if (!prepared) {
      return null;
    }
    const agentDef = await agentDefFor(ctx, threadId, prepared.agentDef, prepared.thread.kind);
    const settings = hostState.settings ?? (await deps.orgSettings.load(deps.orgId));
    const skills = await composeRunSkills({
      orgSkills: plugin.skills,
      discovery: deps.sourceSkills,
      sources: await resolveRunSourceRefs(deps, prepared.scope.sourceIds),
      autoLoad: settings.skillsSourceAutoLoad,
    });
    const liveBox = createCapabilityLiveBox(settings, skills);
    const universe = runCapabilityUniverse({
      plugin,
      threadId,
      agentDef,
      skills,
      prepared,
      settings,
      live: liveBox,
      agents,
      packRegistrations: hostState.packRegistrations,
      events: ctx.events,
      discoverTool: makeDiscoverTool(plugin),
    });
    const scope = runScopeWithSelection(prepared.scope, selector);
    const capabilitySet = runInHostToolScope(scope, () => resolveCapabilitySet(agentDef, universe));
    const isolation = isolationOf(environment);
    const process = await resolveProcessTarget(
      deps,
      environment,
      preparedWorkspacePathsOf(prepared),
      isolation,
    );
    const container = await containerPromptOf(deps, process, isolation);
    const fileAccess = await runTargetFileAccess(deps, prepared);
    const runtime = await runRuntimePromptInfo(deps, prepared, environment, container);
    const delegatedAccessFor = delegatedAccessForOf(deps, prepared, {
      fileAccess,
      runtime,
      process,
      environment,
    });
    const contentGuard = await resolveRunContentGuard(ctx, threadId, selector?.runId, agentDef.id);
    const target = {
      state,
      agent: agentDef,
      agents,
      permissions: prepared.permissions,
      paths: prepared.paths,
      packs: hostState.packRegistrations,
      ...runNotesOf(deps, threadId, capabilitySet.registry.has('my_inbox')),
      capabilitySet,
      universe,
      liveCapabilities: liveCapabilitySourceOf({
        deps,
        threadId,
        events: ctx.events,
        skills,
        live: liveBox,
        initial: hostState,
      }),
      liveCapabilityRevision: hostState.revision,
      skills,
      hooks: await resolveTargetHooks({ deps, plugin, agentDef, cwd: prepared.paths.cwd }),
      ...targetHookReport({ deps, events: ctx.events }),
      ...contentGuard,
      ...targetAutoMode(deps),
      binDirs: plugin.view.binDirsFor(agentDef),
      ...toolchainRunEnv(deps),
      scope,
      fileAccess,
      delegatedAccessFor,
      ...(deps.permissionRules !== undefined
        ? { permissionGrants: runTargetPermissionGrants(deps.permissionRules, deps.orgId) }
        : {}),
      runtime,
      steerMessages: () => ctx.steering.steer(threadId),
      steerFor: (spawnId: string) => ctx.steering.steerRun(threadId, spawnId),
      ackSteerMessages: (itemIds: string[]) => ctx.steering.ack(itemIds),
      compactionRequest: () => compactionRequestOf(ctx, threadId, selector),
      settleCompactionRequest: ctx.compaction.settle,
      runControl: ctx.runControl,
      ...awaitGuardTarget(deps, selector),
      ...(process ? { process } : {}),
      ...(prepared.channelNote ? { channelNote: prepared.channelNote } : {}),
      ...(prepared.channelFacts ? { channelFacts: prepared.channelFacts } : {}),
      ...(prepared.contextNote ? { contextNote: prepared.contextNote } : {}),
      contextEntries: prepared.contextEntries,
    };
    return target;
  };
}

function toolchainRunEnv(deps: OrgRuntimeDeps): {
  pathDirs?: string[];
  env?: Record<string, string>;
} {
  if (deps.toolchain === undefined || process.platform === 'win32') {
    return {};
  }
  const resolution = deps.toolchain.resolve(deps.orgId);
  return {
    ...(resolution.dirs.length === 0 ? {} : { pathDirs: resolution.dirs }),
    ...(resolution.shell === undefined ? {} : { env: { SHELL: resolution.shell } }),
  };
}

async function containerPromptOf(
  deps: OrgRuntimeDeps,
  process: ProcessJobTarget | undefined,
  isolation: RunIsolation | undefined,
): Promise<RuntimePromptContainer | undefined> {
  const containerId = process?.kind === 'container' ? process.containerId : undefined;
  const image = isolation?.mode === 'container' ? isolation.image : undefined;
  return (await describeRunContainer(deps.containers, containerId, image)) ?? undefined;
}

function awaitGuardTarget(
  deps: OrgRuntimeDeps,
  selector: RunTargetSelector | undefined,
): { awaitGuard?: AwaitGuard } {
  if (selector?.runId === undefined || deps.issueExecutions === undefined) {
    return {};
  }
  return { awaitGuard: createSelfAwaitGuard(deps.orgId, deps.issueExecutions, selector.runId) };
}

async function resolveAgentId(
  ctx: RunTargetResolverContext,
  selector: RunTargetSelector | undefined,
): Promise<string | undefined> {
  if (selector?.agentId !== undefined) {
    return selector.agentId;
  }
  if (selector?.runId === undefined) {
    return undefined;
  }
  const run = await ctx.lifecycle.get(selector.runId);
  return run?.agentId;
}

function isolationOf(environment: RunEnvironment | undefined): RunIsolation | undefined {
  if (environment?.isolation?.mode !== 'container') {
    return undefined;
  }
  return { mode: 'container', image: environment.isolation.image ?? DEFAULT_WORKSPACE_IMAGE };
}

async function agentDefFor(
  ctx: RunTargetResolverContext,
  threadId: string,
  agentDef: AgentDefinition,
  threadKind: ThreadKind,
): Promise<AgentDefinition> {
  const requested = ctx.sessionRequested.get(threadId) ?? [];
  const withSkills =
    requested.length > 0
      ? {
          ...agentDef,
          requestedSkills: [...new Set(requested)],
        }
      : agentDef;
  const shellPatterns = await ctx.deps.permissionRules?.shellPatterns(
    ctx.deps.orgId,
    withSkills.id,
  );
  const withRules =
    shellPatterns === undefined ? withSkills : applyShellRulePatterns(withSkills, shellPatterns);
  return withIssueClosing(withRules, threadKind);
}

function withIssueClosing(agentDef: AgentDefinition, threadKind: ThreadKind): AgentDefinition {
  const budget = agentDef.budget;
  if (threadKind !== 'issue' || budget === undefined || budget.policy === 'ask') {
    return agentDef;
  }
  return { ...agentDef, budget: { ...budget, closeOnExhaustion: true } };
}

function makeDiscoverTool(plugin: OrgPluginWiring) {
  return (name: string): ToolDefinition | undefined => plugin.makeRegistry().get(name);
}

function delegatedAccessForOf(
  deps: OrgRuntimeDeps,
  prepared: NonNullable<Awaited<ReturnType<typeof prepareTarget>>>,
  access: {
    fileAccess: Awaited<ReturnType<typeof runTargetFileAccess>>;
    runtime: Awaited<ReturnType<typeof runRuntimePromptInfo>>;
    process: ProcessJobTarget | undefined;
    environment: RunEnvironment | undefined;
  },
) {
  return createDelegatedAccessResolver(
    {
      orgId: deps.orgId,
      agents: deps.agents,
      sources: deps.sources,
      sourceLocation: deps.sourceLocation,
      fileRules: deps.fileRules,
      layout: deps.layout,
      machineConfig: deps.machineConfig,
      ...(deps.worktrees !== undefined ? { worktrees: deps.worktrees } : {}),
      runtimePrompt: deps,
    },
    {
      agent: prepared.agent,
      paths: prepared.paths,
      fileAccess: access.fileAccess,
      refreshFileAccess: () => runTargetFileAccess(deps, prepared),
      runtimeContext: prepared.runtime,
      runtime: access.runtime,
      thread: prepared.thread,
      ...(access.process !== undefined ? { process: access.process } : {}),
      ...(access.environment !== undefined ? { environment: access.environment } : {}),
    },
  );
}

async function resolveRunContentGuard(
  ctx: RunTargetResolverContext,
  threadId: string,
  runId: string | undefined,
  agentId: string,
): Promise<{ contentGuard?: ContentGuardPort }> {
  const triggerId = await triggerInstanceIdOfRun(ctx.lifecycle, runId);
  return await targetContentGuard({
    deps: ctx.deps,
    events: ctx.events,
    threadId,
    ...(runId === undefined ? {} : { runId }),
    agentId,
    ...(triggerId === undefined ? {} : { triggerId }),
  });
}

async function triggerInstanceIdOfRun(
  lifecycle: RunLifecycleStore,
  runId: string | undefined,
): Promise<string | undefined> {
  if (runId === undefined) {
    return undefined;
  }
  const record = await lifecycle.get(runId).catch(() => null);
  return record?.triggerInstanceId;
}
