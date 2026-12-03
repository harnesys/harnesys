import { type RunEnvironment, RunEnvironmentSchema } from '@harnesys/contracts';
import type { ProcessJobTarget, RunToolControl, RuntimePromptContainer } from 'harnesys';
import {
  type AgentDefinition,
  type CapabilityUniverse,
  createLoadToolsTool,
  createRunEventFeed,
  createThreadsHistoryTool,
  type InMemoryRuntimeState,
  type PackRegistration,
  type RunEventStore,
  type RunLifecycleStore,
  type RunRegistry,
  resolveCapabilitySet,
  THREADS_HISTORY_TOOL,
  type ToolDefinition,
} from 'harnesys';
import { DEFAULT_WORKSPACE_IMAGE, type RunIsolation } from '../../domain/fleet/placement.ts';
import { type AwaitGuard, createSelfAwaitGuard } from './await-signal-resolvers.ts';
import { groupHistoryCoverageOf } from './branch-state-seed.ts';
import { composeRunSkills } from './compose-run-skills.ts';
import { createDirectoryTeamCardNote } from './directory-team-card.ts';
import { groupMembersOf } from './group-members.ts';
import { describeRunContainer } from './host-facts.ts';
import { runInHostToolScope } from './host-tool-scope.ts';
import type { OrgPluginWiring } from './org-plugin-wiring.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { createAgentsResolve } from './org-runtime-agents.ts';
import type { CompactionChannel } from './org-runtime-compaction-channel.ts';
import { runTargetFileAccess, runTargetFileAccessForAgent } from './org-runtime-file-access.ts';
import { resolveTargetHooks, targetHookReport } from './org-runtime-hooks.ts';
import {
  applyShellRulePatterns,
  runTargetPermissionGrants,
} from './org-runtime-permission-rules.ts';
import { type SteeringChannel } from './org-runtime-queue.ts';
import { resolveRunSourceRefs } from './org-runtime-source-refs.ts';
import { prepareTarget, runtimeOptionsOf, type TargetCache } from './prepare-org-target.ts';
import { runRuntimePromptInfo } from './runtime-prompt.ts';
import { preparedWorkspacePathsOf, resolveProcessTarget } from './workspace-target.ts';

export interface RunTargetResolverContext {
  deps: OrgRuntimeDeps;
  plugin: OrgPluginWiring;
  agentsResolve: Awaited<ReturnType<typeof createAgentsResolve>>;
  packRegistrations: PackRegistration[];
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

export function createRunTargetResolver(ctx: RunTargetResolverContext) {
  return async function resolveRunTarget(
    threadId: string,
    state: InMemoryRuntimeState,
    selector?: RunTargetSelector,
  ) {
    const { deps, plugin } = ctx;
    const agents = await ctx.agentsResolve.refresh();
    const modeOverride = ctx.requestedModes.get(threadId);
    const agentId = await resolveAgentId(ctx, selector);
    if (agentId === undefined) {
      return null;
    }
    const environment = await environmentOf(ctx, selector);
    const groupMembers = await groupMembersOf(deps, threadId, agentId);
    const prepared = await prepareTarget(
      deps,
      threadId,
      agentId,
      ctx.targetCache,
      runtimeOptionsOf(environment, modeOverride, groupHistoryCoverageOf(state), groupMembers),
    );
    if (!prepared) {
      return null;
    }
    const agentDef = await agentDefFor(ctx, threadId, prepared.agentDef);
    const discoverServers = new Set(
      (await deps.agents.findById(deps.orgId, agentDef.id))?.mcpServers ??
        agentDef.mcpServers ??
        [],
    );
    const agentRecords = new Map(
      (await deps.agents.list(deps.orgId)).map((agent) => [agent.id, agent] as const),
    );
    const skills = await composeRunSkills({
      orgSkills: plugin.skills,
      discovery: deps.sourceSkills,
      sources: await resolveRunSourceRefs(deps, prepared.scope.sourceIds),
      autoLoad: deps.orgSettings.get(deps.orgId).skillsSourceAutoLoad,
    });
    const universe: CapabilityUniverse = {
      registrations: ctx.packRegistrations,
      baseRegistry: withThreadHistory(plugin.makeRegistry(), {
        threadId,
        events: ctx.events,
      }),
      roster: agents.list(agentDef),
      fsSkills: skills,
      mode: prepared.mode,
      permissions: prepared.permissions,
      makeLoadSkill: () => plugin.makeLoadSkill(skills),
      makeLoadTools: (registry: RunRegistry) =>
        createLoadToolsTool(
          new Map(
            [...registry].map(([name, entry]) => [
              name,
              { ...entry.def, exposure: entry.exposure } as ToolDefinition,
            ]),
          ),
        ),
      discoverTool: makeDiscoverTool(ctx, discoverServers),
    };
    const capabilitySet = runInHostToolScope(prepared.scope, () =>
      resolveCapabilitySet(agentDef, universe),
    );
    const isolation = isolationOf(environment);
    const process = await resolveProcessTarget(
      deps,
      environment,
      preparedWorkspacePathsOf(prepared),
      isolation,
    );
    const container = await containerPromptOf(deps, process, isolation);
    const target = {
      state,
      agent: agentDef,
      agents,
      permissions: prepared.permissions,
      paths: prepared.paths,
      packs: ctx.packRegistrations,
      ...directoryNotes(deps, capabilitySet.registry.has('my_inbox')),
      capabilitySet,
      universe,
      skills,
      hooks: await resolveTargetHooks({ deps, plugin, agentDef, cwd: prepared.paths.cwd }),
      ...targetHookReport({ deps, events: ctx.events }),
      binDirs: plugin.view.binDirsFor(agentDef),
      scope: prepared.scope,
      fileAccess: await runTargetFileAccess(deps, prepared),
      fileAccessFor: (agent: AgentDefinition) =>
        runTargetFileAccessForAgent(
          { ...deps, agentRecordOf: (id) => agentRecords.get(id) },
          prepared,
          agent.id,
        ),
      ...(deps.permissionRules !== undefined
        ? { permissionGrants: runTargetPermissionGrants(deps.permissionRules, deps.orgId) }
        : {}),
      runtime: await runRuntimePromptInfo(deps, prepared, environment, container),
      steerMessages: () => ctx.steering.steer(threadId),
      steerFor: (spawnId: string) => ctx.steering.steerRun(threadId, spawnId),
      ackSteerMessages: (itemIds: string[]) => ctx.steering.ack(itemIds),
      compactionRequest: () =>
        selector?.runId === undefined
          ? Promise.resolve(null)
          : ctx.compaction.request(threadId, selector.runId),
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

function directoryNotes(deps: OrgRuntimeDeps, inboxAvailable?: boolean) {
  return deps.directory === undefined
    ? {}
    : {
        notes: [
          createDirectoryTeamCardNote({
            orgId: deps.orgId,
            directory: deps.directory,
            ...(deps.inbox === undefined ? {} : { inbox: deps.inbox }),
            ...(inboxAvailable === undefined ? {} : { inboxAvailable }),
            agents: deps.agents,
          }),
        ],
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

async function environmentOf(
  ctx: RunTargetResolverContext,
  selector: RunTargetSelector | undefined,
): Promise<RunEnvironment | undefined> {
  if (selector?.runId === undefined) {
    return undefined;
  }
  const run = await ctx.lifecycle.get(selector.runId);
  return parseEnvironment(run?.environmentJson);
}

function parseEnvironment(json: string | undefined): RunEnvironment | undefined {
  if (json === undefined) {
    return undefined;
  }
  try {
    const parsed = RunEnvironmentSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function isolationOf(environment: RunEnvironment | undefined): RunIsolation | undefined {
  if (environment?.isolation?.mode !== 'container') {
    return undefined;
  }
  return { mode: 'container', image: environment.isolation.image ?? DEFAULT_WORKSPACE_IMAGE };
}

function withThreadHistory(
  base: Map<string, ToolDefinition>,
  deps: { threadId: string; events: RunEventStore },
): Map<string, ToolDefinition> {
  const registry = new Map(base);
  registry.set(THREADS_HISTORY_TOOL, createThreadsHistoryTool(deps));
  return registry;
}

async function agentDefFor(
  ctx: RunTargetResolverContext,
  threadId: string,
  agentDef: AgentDefinition,
): Promise<AgentDefinition> {
  const requested = ctx.sessionRequested.get(threadId) ?? [];
  const withSkills =
    requested.length > 0
      ? {
          ...agentDef,
          skills: [...new Set([...(agentDef.skills ?? []), ...requested])],
        }
      : agentDef;
  const shellPatterns = await ctx.deps.permissionRules?.shellPatterns(
    ctx.deps.orgId,
    withSkills.id,
  );
  return shellPatterns === undefined
    ? withSkills
    : applyShellRulePatterns(withSkills, shellPatterns);
}

function makeDiscoverTool(ctx: RunTargetResolverContext, discoverServers: ReadonlySet<string>) {
  return (name: string): ToolDefinition | undefined => {
    const def = ctx.plugin.makeRegistry().get(name);
    if (def === undefined) {
      return undefined;
    }
    const server = def.operations?.includes('mcp') === true ? def.group : undefined;
    if (server === undefined) {
      return def;
    }
    return discoverServers.has(server) ? def : undefined;
  };
}
