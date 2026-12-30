import { delimiter } from 'node:path';
import type { MessageQuote } from '@harnesys/contracts';

import type { Attachment } from '../domain/attachment.ts';
import type { Event } from '../domain/snapshot.ts';
import type { Logger } from '../ports/logger.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import {
  bindCapabilitySetTools,
  capabilityNoteProviders,
  resolveAgentIdentity,
} from './agent-identity.ts';
import type { CapabilitySet } from './capability-set.ts';
import { projectToolRegistry } from './capability-set.ts';
import { compileOrThrow } from './compile.ts';
import type { GraphOpts } from './graph.ts';
import { abandonForeignSnapshot, decisionTextOf } from './graph-snap.ts';
import type {
  BackgroundReportInput,
  BackgroundSpawnRegistry,
  ChildAbortRegistry,
} from './graph-spawn.ts';
import { createHookBus } from './hooks/bus.ts';
import type { HookEmitCtx } from './hooks/emit-hook.ts';
import { createHookRuntimeCtx } from './hooks/runtime-ctx.ts';
import type { PackRunMap } from './packs/pack-run.ts';
import type { RunEngineDeps, RunTargetOpts } from './run-engine-types.ts';

interface HitlAnswer {
  interruptId: string;
  payload?: unknown;
  rejected?: boolean;
  note?: string;
}
export function composeRunEnv(
  binDirs: string[] | undefined,
  pathDirs: string[] | undefined,
  extraEnv: Record<string, string> | undefined,
): Record<string, string> | undefined {
  const hasPathDirs = (binDirs?.length ?? 0) + (pathDirs?.length ?? 0) > 0;
  const hasExtra = extraEnv !== undefined && Object.keys(extraEnv).length > 0;
  if (!hasPathDirs && !hasExtra) {
    return undefined;
  }
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) {
      env[key] = value;
    }
  }
  if (hasPathDirs) {
    const seen = new Set<string>();
    const dirs: string[] = [];
    for (const dir of [
      ...(binDirs ?? []),
      ...(pathDirs ?? []),
      ...(env.PATH ?? '').split(delimiter),
    ]) {
      if (dir === '' || seen.has(dir)) {
        continue;
      }
      seen.add(dir);
      dirs.push(dir);
    }
    env.PATH = dirs.join(delimiter);
  }
  if (extraEnv !== undefined) {
    Object.assign(env, extraEnv);
  }
  return env;
}
function hookEnvBase(runEnv: Record<string, string> | undefined): Record<string, string> {
  return runEnv?.PATH !== undefined ? { PATH: runEnv.PATH } : {};
}
interface UserInput {
  text: string;
  attachments?: Attachment[];
  origin?: string;
  quote?: MessageQuote;
}
async function findLastAnswer(deps: RunEngineDeps, runId: string): Promise<HitlAnswer | null> {
  const history = await deps.events.tail(runId, 0);
  let last: HitlAnswer | null = null;
  for (const event of history) {
    if (event.type === 'hitl.answer') {
      last = {
        interruptId: event.interruptId,
        payload: event.payload,
        rejected: event.rejected,
        note: event.note,
      };
    }
  }
  return last;
}
async function findFirstUser(deps: RunEngineDeps, runId: string): Promise<UserInput | null> {
  const history = await deps.events.tail(runId, 0);
  for (const event of history) {
    if (event.type === 'user') {
      return {
        text: event.text,
        attachments: event.attachments,
        origin: event.origin,
        quote: event.quote,
      };
    }
  }
  return null;
}
export interface PrepareExecuteGraphOptsArgs {
  deps: RunEngineDeps;
  opts: RunTargetOpts;
  runId: string;
  signal: AbortSignal;
  hookCache: Map<string, HookEmitCtx>;
  runLogger: Logger;
  childJournal: (spawnId: string, ev: Event) => void;
  ensureChildRun: (
    spawnId: string,
    agentId: string,
    agentName?: string,
    runtimeOnly?: boolean,
  ) => Promise<void>;
  childAborts?: ChildAbortRegistry;
  backgroundSpawns?: BackgroundSpawnRegistry;
  backgroundReport?: (input: BackgroundReportInput) => void;
}
export async function prepareExecuteGraphOpts(
  args: PrepareExecuteGraphOptsArgs,
): Promise<GraphOpts> {
  const {
    deps,
    opts,
    runId,
    signal,
    hookCache,
    runLogger,
    childJournal,
    ensureChildRun,
    childAborts,
    backgroundSpawns,
    backgroundReport,
  } = args;
  const rawAnswer = await findLastAnswer(deps, runId);
  let snap = await opts.state.load();
  const isActiveResumeAnswer = (
    candidate: HitlAnswer | null,
    snapshot: typeof snap,
  ): candidate is HitlAnswer =>
    candidate !== null &&
    snapshot?.cursor.interrupt !== undefined &&
    candidate.interruptId === snapshot.cursor.interrupt.interruptId;
  if (!isActiveResumeAnswer(rawAnswer, snap)) {
    const foreign =
      snap !== null && snap.runId !== runId ? await findLastAnswer(deps, snap.runId) : null;
    await abandonForeignSnapshot(opts.state, runId, decisionTextOf(foreign));
    snap = await opts.state.load();
  }
  const answer = isActiveResumeAnswer(rawAnswer, snap) ? rawAnswer : null;
  const firstUser = await findFirstUser(deps, runId);
  const user = answer === null ? firstUser : null;
  const agent = opts.agent;
  const plan = compileOrThrow(agent, runLogger);
  const startNodeId = answer === null ? undefined : snap?.cursor.interrupt?.nodeId;
  let runRegistry: Map<string, ToolDefinition>;
  let packOutputs: PackRunMap;
  let capabilitySet: CapabilitySet;
  if (opts.capabilitySet !== undefined) {
    runRegistry = projectToolRegistry(opts.capabilitySet.registry);
    packOutputs = opts.capabilitySet.packOutputs;
    capabilitySet = opts.capabilitySet;
  } else {
    const identity = resolveAgentIdentity(agent, {
      baseRegistry: deps.toolRegistry,
      registrations: opts.packs ?? deps.packRegistrations ?? [],
      fsSkills: opts.skills ?? deps.skills,
      ...(opts.permissions !== undefined ? { permissions: opts.permissions } : {}),
      logger: runLogger,
    });
    runRegistry = identity.toolRegistry;
    packOutputs = identity.packOutputs;
    capabilitySet = identity.capabilitySet;
  }
  bindCapabilitySetTools(agent, capabilitySet, runRegistry, opts.skills ?? deps.skills);
  const cwd = opts.paths?.cwd ?? '';
  const runEnv = composeRunEnv(opts.binDirs, opts.pathDirs, opts.env);
  const record = await deps.lifecycle.get(runId);
  const graphOpts: GraphOpts = {
    agent,
    runId,
    input: answer === null ? (user ?? snap?.initialInput ?? null) : null,
    inputRecorded: answer === null && user !== null,
    state: opts.state,
    permissions: opts.permissions,
    paths: opts.paths,
    models: deps.models,
    toolRegistry: runRegistry,
    plan,
    toolMessages: deps.toolMessages,
    mergeState: deps.mergeState,
    signal,
    startNodeId,
    notes: opts.notes,
    capabilitySet,
    capabilityNotes: capabilityNoteProviders(capabilitySet),
    skills: opts.skills ?? deps.skills,
    packOutputs,
    universe: opts.universe,
    ...(opts.liveCapabilities !== undefined ? { liveCapabilities: opts.liveCapabilities } : {}),
    ...(opts.liveCapabilityRevision !== undefined
      ? { liveCapabilityRevision: opts.liveCapabilityRevision }
      : {}),
    env: runEnv,
    process: opts.process,
    ...(opts.osSandbox !== undefined ? { osSandbox: opts.osSandbox } : {}),
    fileAccess: opts.fileAccess,
    delegatedAccessFor: opts.delegatedAccessFor,
    delegatedApprovals: deps.delegatedApprovals,
    runtime: opts.runtime,
    ...(opts.steerMessages ? { steerMessages: opts.steerMessages } : {}),
    ...(opts.ackSteerMessages ? { ackSteerMessages: opts.ackSteerMessages } : {}),
    ...(opts.compactionRequest ? { compactionRequest: opts.compactionRequest } : {}),
    ...(opts.settleCompactionRequest
      ? { settleCompactionRequest: opts.settleCompactionRequest }
      : {}),
    ...(record?.purpose === 'compact' ? { compactOnly: true } : {}),
    agents: opts.agents ?? deps.agents,
    outputHint: startNodeId === undefined ? undefined : (snap?.cursor.interrupt?.output ?? null),
    rejected: answer?.rejected === true,
    resumePayload: answer?.payload,
    resumeInterruptId: answer?.interruptId,
    ...(opts.permissionGrants !== undefined ? { permissionGrants: opts.permissionGrants } : {}),
    ...(opts.autoMode !== undefined ? { autoMode: opts.autoMode } : {}),
    ...(opts.contentGuard !== undefined ? { contentGuard: opts.contentGuard } : {}),
    ...(answer?.note !== undefined ? { resumeNote: answer.note } : {}),
    childJournal,
    ensureChildRun,
    ...(childAborts !== undefined ? { childAborts } : {}),
    ...(backgroundSpawns !== undefined ? { backgroundSpawns } : {}),
    ...(backgroundReport !== undefined ? { backgroundReport } : {}),
    ...(opts.steerFor ? { steerFor: opts.steerFor } : {}),
    ...(opts.runControl ? { runControl: opts.runControl } : {}),
    ...(opts.awaitGuard ? { awaitGuard: opts.awaitGuard } : {}),
    ...(deps.modelGate ? { modelGate: deps.modelGate } : {}),
    ...(deps.childRunner ? { childRunner: deps.childRunner } : {}),
    logger: runLogger,
    ...(opts.channelNote ? { channelNote: opts.channelNote } : {}),
    ...(opts.channelFacts ? { channelFacts: opts.channelFacts } : {}),
    ...(opts.contextNote ? { contextNote: opts.contextNote } : {}),
    ...(opts.contextEntries ? { contextEntries: opts.contextEntries } : {}),
  };
  let hooksEmit = opts.hooksEmit;
  if (hooksEmit === undefined) {
    const cached = hookCache.get(runId);
    if (cached !== undefined) {
      hooksEmit = cached;
    } else {
      const bindings = [...(deps.hooks ?? []), ...(opts.hooks ?? [])];
      if (bindings.length > 0) {
        hooksEmit = {
          bus: createHookBus({
            bindings,
            ctx: createHookRuntimeCtx({
              deps,
              agent,
              runRegistry,
              cwd,
              envBase: hookEnvBase(runEnv),
              signal,
              parent: graphOpts,
              ...(opts.hookReport ? { report: opts.hookReport } : {}),
            }),
          }),
          sessionId: opts.state.sessionId,
          runId,
          agentId: agent.id,
          threadId: opts.state.sessionId,
          cwd,
          permissionMode: '',
        };
        hookCache.set(runId, hooksEmit);
      }
    }
  }
  graphOpts.hooks = hooksEmit;
  return graphOpts;
}
