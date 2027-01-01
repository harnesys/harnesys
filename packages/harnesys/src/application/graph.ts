import { DEFAULT_MEMORY_POLICY, type MessageQuote, type SandboxPolicy } from '@harnesys/contracts';
import { evaluateDecision } from '../adapters/ai-decision-provider.ts';
import { callModel } from '../adapters/ai-llm-adapter.ts';
import {
  EVENT_TYPES,
  MEMORY_REMIND_DEFAULT,
  PASSTHROUGH_MODEL_EVENTS,
  STATE_SPAWN_STARTED_KEY,
} from '../constants.ts';
import {
  type AgentDefinition,
  type AgentGenerationSettings,
  type AgentModelRef,
  type BudgetExtension,
  DEFAULT_MAX_STOP_ATTEMPTS,
  type Node,
  type NodePlacement,
  type ToolCallBatch,
  type ToolCallFixed,
} from '../domain/agent-definition.ts';
import { ORG_DECISION_MODEL_REF } from '../domain/agent-graph-model.ts';
import type { Attachment, AttachmentKind } from '../domain/attachment.ts';
import { AskUserInterrupt, codedRunError, WaitInterrupt } from '../domain/errors.ts';
import type { JsonSchema } from '../domain/json-schema.ts';
import { quoteBlockText } from '../domain/message-quote.ts';
import { createPollGuard } from '../domain/poll-guard.ts';
import type { ProcessJobTarget } from '../domain/process-job.ts';
import type { Event } from '../domain/snapshot.ts';
import type { AutoModePort } from '../ports/auto-mode.ts';
import type { ContentGuardPort } from '../ports/content-guard.ts';
import type { AgentsResolve } from '../ports/create-runtime.ts';
import type { DelegatedAccessResolver } from '../ports/delegated-access.ts';
import type { DelegatedApprovalPort } from '../ports/delegated-approval.ts';
import type { FileAccessPolicy } from '../ports/file-access.ts';
import type { ContextFileRunEntry } from '../ports/llm-plan.ts';
import type { Logger } from '../ports/logger.ts';
import type { ModelGatePorts } from '../ports/model-concurrency.ts';
import type { ModelBinding, ModelKind, ModelsPort, ProviderConfig } from '../ports/models.ts';
import type { PathsConfig } from '../ports/paths.ts';
import type { PermissionGrantsPort } from '../ports/permission-grants-port.ts';
import type { PermissionMap } from '../ports/permissions.ts';
import type { RuntimePromptInfo } from '../ports/runtime-prompt.ts';
import type { RuntimeState } from '../ports/runtime-state.ts';
import type { SkillRegistry } from '../ports/skills.ts';
import type { RunToolControl, ToolDefinition } from '../ports/tools.ts';
import { toolSideEffectFor } from '../ports/tools.ts';
import { bindCapabilitySetTools, capabilityNoteProviders } from './agent-identity.ts';
import {
  type BudgetLeft,
  type BudgetOver,
  type BudgetState,
  budgetInterruptId,
  budgetLeft,
  budgetLimitOf,
  budgetOver,
  budgetReason,
  budgetUsedOf,
  DEFAULT_EXTEND_PERCENT,
  defaultExtension,
  effectiveTokens,
  extendState,
} from './budget.ts';
import type { CapabilitySet, CapabilityUniverse } from './capability-set.ts';
import { projectToolRegistry, resolveCapabilitySet } from './capability-set.ts';
import {
  type CompactionOutcome,
  type CompactionRequestChannel,
  type CompactionRequestSettle,
  teeCompactionOutcome,
} from './compaction/request.ts';
import {
  type CompactionGuard,
  type CompactionPassContext,
  type CompactionPassEvent,
  type CompactionSkipReason,
  compactForced,
  runForcedCompaction,
  runSummaryPassIfDue,
} from './compaction/run.ts';
import type { Plan } from './compile.ts';
import {
  buildContextSnapshots,
  type ContextNoteSnapshot,
  type ContextSnapshot,
  contextMessageOf,
  contextNoteSnapshot,
  diffContextSnapshots,
} from './context-events.ts';
import type { Slots } from './expr-eval.ts';
import { evalExpr } from './expr-eval.ts';
import { composeTimeoutSignal, getExternalTimeouts } from './external-timeouts.ts';
import {
  appendAssistantNote,
  appendMapResultsMessage,
  appendSpawnResultsMessage,
  applyAgentControlToolResults,
  clearQueuedHandoff,
  clearQueuedMap,
  clearQueuedSpawns,
  collectPlanNodeTypes,
  droppedControlQueueNote,
} from './graph-agent-controls.ts';
import { isSkippedEntry, matchOutgoingEdge } from './graph-edges.ts';
import { type HandoffNodeSpec, prepareHandoff, STATE_HANDOFF_HOPS_KEY } from './graph-handoff.ts';
import {
  applyReducer,
  findBind,
  isPort,
  type MergeStateFn,
  resolveAgentModelRef,
  resolveModelForPort,
  stateKeyOf,
} from './graph-helpers.ts';
import { executeMap, type MapNodeSpec, prepareMap } from './graph-map.ts';
import {
  parseRouteDecision,
  type RouteDecision,
  routeDecisionOf,
  routeDecisionQuestions,
  routeInstruction,
  routeOutputSchema,
} from './graph-route.ts';
import { mkEv, mkSnap, type SnapCtx } from './graph-snap.ts';
import {
  type BackgroundReportInput,
  type BackgroundSpawnRegistry,
  type ChildAbortRegistry,
  type ChildRunner,
  executeSpawn,
  type PreparedSpawn,
  prepareSpawn,
  type SpawnNodeSpec,
} from './graph-spawn.ts';
import { applySteerMessages, type SteerMessage } from './graph-steer.ts';
import { prepareWait, type WaitNodeSpec } from './graph-wait.ts';
import { screenMemoryFactNotes } from './guard-notes.ts';
import {
  emitHook,
  type HookEmitCtx,
  hookBlockEffect,
  hookContextText,
  hookRemindEffect,
  hookStopEffect,
  resolveHookCtx,
  stopHookBlockMessage,
} from './hooks/emit-hook.ts';
import type { LiveCapabilitySource } from './live-capabilities.ts';
import { isContextOverflowError, type LlmResult, runLlmGenerate } from './llm.ts';
import {
  type BudgetPolicyNote,
  type BudgetSource,
  budgetNote,
  budgetPolicyNote,
  type LlmNote,
  type LlmNoteContext,
  type LlmNoteProvider,
  loopNote,
  sameFailureNote,
} from './llm-notes.ts';
import {
  DEFAULT_STRUCTURED_OUTPUT_REPAIR_ATTEMPTS,
  MAX_STRUCTURED_OUTPUT_REPAIR_ATTEMPTS,
  repairPromptFor,
} from './llm-schema.ts';
import {
  DEFAULT_STALL_WINDOW_MS,
  ModelPhaseWatchdog,
  ModelStalledError,
  type StallReason,
  StallRestartBudget,
  stallMaxRestartsOf,
  stallWindowMsOf,
} from './llm-stall-watchdog.ts';
import {
  createLoopGuardState,
  NUDGE_AFTER_IDENTICAL_CALLS,
  NUDGE_AFTER_SAME_FAILURES,
  recordToolCall,
  recordToolResult,
  resetToolResultFailures,
  STOP_AFTER_IDENTICAL_CALLS,
  STOP_AFTER_SAME_FAILURES,
  toolCallSignature,
} from './loop-guard.ts';
import { enforceNudge } from './memory/enforce.ts';
import type { MessageSource, MessageSourceKind } from './message-source.ts';
import { stampMessageSource } from './message-source.ts';
import type { PackRunMap } from './packs/pack-run.ts';
import {
  effectiveSkillRegistry,
  printPackDiagnostics,
  selectPackOutputs,
} from './packs/pack-run.ts';
import { isProviderError, providerErrorCode } from './provider-error.ts';
import { executeToolCall, type ToolCallResult } from './tool-call.ts';
import {
  buildToolMessage,
  collectUnansweredToolCalls,
  SYNTHETIC_TOOL_RESULT_ENDED,
  serializeToolResult,
  type ToolMessage,
  type UnansweredToolCall,
} from './tool-message.ts';
import { sandboxDenyText } from './tool-permission.ts';

export type { MergeStateFn } from './graph-helpers.ts';

function positiveWindow(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function windowSource(
  value: unknown,
): { context_length?: number; top_provider?: { context_length?: number } } | undefined {
  if (value && typeof value === 'object') {
    return value as { context_length?: number; top_provider?: { context_length?: number } };
  }
  return undefined;
}

function hasHost(value: unknown): value is { host?: unknown } {
  return typeof value === 'object' && value !== null && 'host' in value;
}

function effectiveModelWindow(binding: ModelBinding): number | undefined {
  const m = binding.model;
  const model = positiveWindow(m.context_length) ?? positiveWindow(m.top_provider?.context_length);
  const host = hasHost(m) ? windowSource(m.host) : undefined;
  const hostModel =
    positiveWindow(host?.context_length) ?? positiveWindow(host?.top_provider?.context_length);
  return model ?? hostModel;
}

function isApprovedFalse(payload: unknown): boolean {
  return Boolean(
    payload &&
      typeof payload === 'object' &&
      (
        payload as {
          approved?: unknown;
        }
      ).approved === false,
  );
}
function compactionFailNote(error: string): LlmNote {
  return {
    tag: 'compaction',
    text: `Compaction failed: ${error}. Continue work with the current context; it will retry on a later step.`,
  };
}
function contextPressureNote(): LlmNote {
  return {
    tag: 'compaction',
    text:
      'Context is almost full. Wrap up soon: finish the current task, avoid starting new ' +
      'subtasks, and persist important facts and decisions to memory or the plan now.',
  };
}
function compactionSkipNote(reason: CompactionSkipReason): LlmNote {
  if (reason === 'near-threshold') {
    return {
      tag: 'compaction',
      text:
        'Context is approaching the compaction threshold. This conversation may be summarized ' +
        'and compressed soon: persist any important facts and decisions to memory or the plan now.',
    };
  }
  if (reason === 'invalid-output-reserve') {
    return {
      tag: 'compaction',
      text:
        'Compaction is disabled: Max tokens reach the model context window. ' +
        'Lower "Max tokens" in the agent model settings.',
    };
  }
  if (reason === 'breaker-open') {
    return {
      tag: 'compaction',
      text:
        'Automatic compaction is paused: the last summary attempts failed repeatedly. ' +
        'Keep responses short and avoid reading large files until compaction is retried.',
    };
  }
  if (reason === 'rapid-refill') {
    return {
      tag: 'compaction',
      text:
        'Context refills immediately after each compaction. Finish the current task and ' +
        'produce the final report instead of loading more data.',
    };
  }
  return {
    tag: 'compaction',
    text:
      'Compaction is disabled: the context window of this model is unknown. ' +
      'Set the context window in the provider catalog or in the agent compaction settings.',
  };
}
interface BudgetResume {
  extend?: number;
  close?: boolean;
}
function budgetResumeOf(payload: unknown): BudgetResume {
  if (!payload || typeof payload !== 'object') {
    return {};
  }
  const rec = payload as {
    extend?: unknown;
    close?: unknown;
  };
  const out: BudgetResume = {};
  if (typeof rec.extend === 'number' && Number.isFinite(rec.extend) && rec.extend >= 1) {
    out.extend = Math.floor(rec.extend);
  }
  if (rec.close === true) {
    out.close = true;
  }
  return out;
}
function presentedToolMessage(messages: unknown, toolCallId: string): string | undefined {
  if (!Array.isArray(messages)) {
    return undefined;
  }
  for (let i = messages.length - 1; i >= 0; i--) {
    const item = messages[i] as Record<string, unknown> | null | undefined;
    if (!item || typeof item !== 'object') {
      continue;
    }
    if (item.role !== 'tool' || item.toolCallId !== toolCallId) {
      continue;
    }
    return typeof item.content === 'string' ? item.content : undefined;
  }
  return undefined;
}
function sourceOfEvent(event: Event, kind?: MessageSourceKind, toolCallId?: string): MessageSource {
  return {
    runId: event.runId,
    seq: event.sequence,
    engSeq: typeof event.metadata?.engSeq === 'number' ? event.metadata.engSeq : undefined,
    ...(kind !== undefined ? { kind } : {}),
    ...(kind === 'tool' && toolCallId !== undefined ? { toolCallId } : {}),
  };
}
function stampFromEvent(
  message: unknown,
  event: Event,
  kind?: MessageSourceKind,
  toolCallId?: string,
): void {
  stampMessageSource(message, sourceOfEvent(event, kind, toolCallId));
}
function stampToolSource(messages: unknown, toolCallId: string, src: MessageSource | null): void {
  if (!Array.isArray(messages)) {
    return;
  }
  for (let i = messages.length - 1; i >= 0; i--) {
    const item = messages[i] as Record<string, unknown> | null | undefined;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    if (item.role === 'tool' && item.toolCallId === toolCallId) {
      stampMessageSource(item, src);
      return;
    }
  }
}
function toolSourceOf(event: Event): MessageSource {
  const meta = event.metadata as Record<string, unknown> | undefined;
  return sourceOfEvent(
    event,
    'tool',
    typeof meta?.toolCallId === 'string' ? meta.toolCallId : undefined,
  );
}
function stampCompactionAnchor(messages: unknown, src: MessageSource): void {
  if (!Array.isArray(messages)) {
    return;
  }
  for (let i = messages.length - 1; i >= 0; i--) {
    const item = messages[i] as Record<string, unknown> | null | undefined;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    if (item.kind === 'compaction') {
      stampMessageSource(item, src);
      return;
    }
  }
}
function repairDanglingToolCalls(messages: unknown[]): UnansweredToolCall[] {
  const dangling = collectUnansweredToolCalls(messages);
  if (dangling.length === 0) {
    return [];
  }
  const fixed: ToolMessage[] = dangling.map((c) =>
    buildToolMessage({
      toolCallId: c.toolCallId,
      name: c.name,
      content: SYNTHETIC_TOOL_RESULT_ENDED,
    }),
  );
  messages.push(...fixed);
  return dangling;
}
const LENGTH_CUT_CONTINUATIONS = 2;
function lengthCutLimitOf(agent: AgentDefinition): number {
  const value = agent.generation?.context?.lengthCutContinuations;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : LENGTH_CUT_CONTINUATIONS;
}
const LENGTH_CUT_NOTE =
  '[output-limit] Your previous message was cut off by the max output tokens limit. ' +
  'Continue from exactly where you stopped: no recap, no repetition, produce the remaining ' +
  'content in smaller pieces.';
function pushContinuationMessage(
  state: Record<string, unknown>,
  messagesExpr: string | undefined,
): void {
  const key = messagesExpr ? stateKeyOf(messagesExpr) : 'messages';
  if (!key) {
    return;
  }
  let arr = state[key];
  if (!Array.isArray(arr)) {
    arr = [];
    state[key] = arr;
  }
  const note: Record<string, unknown> = { role: 'user', content: LENGTH_CUT_NOTE };
  stampMessageSource(note, null);
  (arr as unknown[]).push(note);
}
function normalizeInputAttachments(input: unknown): {
  text?: string;
  attachments?: Attachment[];
  origin?: string;
  quote?: MessageQuote;
  mentionedActorIds?: string[];
} {
  if (typeof input === 'string') {
    return input ? { text: input } : {};
  }
  if (!input || typeof input !== 'object') {
    return {};
  }
  const rec = input as Record<string, unknown>;
  const text = typeof rec.text === 'string' ? rec.text : undefined;
  const origin = typeof rec.origin === 'string' ? rec.origin : undefined;
  const quote = rec.quote as MessageQuote | undefined;
  const mentionedActorIds = Array.isArray(rec.mentionedActorIds)
    ? rec.mentionedActorIds.filter((id): id is string => typeof id === 'string')
    : undefined;
  const atts: Attachment[] = [];
  const seenPaths = new Set<string>();
  if (Array.isArray(rec.attachments)) {
    for (const a of rec.attachments as Record<string, unknown>[]) {
      const k = a.kind as AttachmentKind;
      if (k === 'image' || k === 'audio' || k === 'video' || k === 'file') {
        const path = typeof a.path === 'string' ? a.path : '';
        if (path) {
          seenPaths.add(path);
        }
        atts.push({
          id: typeof a.id === 'string' ? a.id : crypto.randomUUID(),
          kind: k,
          name: typeof a.name === 'string' ? a.name : 'file',
          mediaType: typeof a.mediaType === 'string' ? a.mediaType : '',
          path,
        });
      }
    }
  }
  const pushFiles = (arr: unknown, kind: AttachmentKind) => {
    if (!Array.isArray(arr)) {
      return;
    }
    for (const f of arr as Record<string, unknown>[]) {
      const p = typeof f.path === 'string' ? f.path : '';
      if (!p || seenPaths.has(p)) {
        continue;
      }
      seenPaths.add(p);
      atts.push({
        id: crypto.randomUUID(),
        kind,
        name: typeof f.name === 'string' && f.name ? f.name : (p.split(/[\\/]/).at(-1) ?? 'file'),
        mediaType: typeof f.mediaType === 'string' ? f.mediaType : '',
        path: p,
      });
    }
  };
  pushFiles(rec.images, 'image');
  pushFiles(rec.audio, 'audio');
  pushFiles(rec.video, 'video');
  pushFiles(rec.files, 'file');
  return {
    text: text || undefined,
    attachments: atts.length > 0 ? atts : undefined,
    origin: origin || undefined,
    quote,
    ...(mentionedActorIds && mentionedActorIds.length > 0 ? { mentionedActorIds } : {}),
  };
}
function messageContentText(content: unknown): string | undefined {
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return undefined;
  }
  const parts: string[] = [];
  for (const raw of content) {
    if (typeof raw === 'string') {
      if (raw) {
        parts.push(raw);
      }
      continue;
    }
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    const part = raw as { type?: unknown; text?: unknown };
    if ((part.type === 'text' || part.type === undefined) && typeof part.text === 'string') {
      parts.push(part.text);
    }
  }
  return parts.length > 0 ? parts.join('\n') : undefined;
}
function latestUserMessageText(messages: unknown): string | undefined {
  if (!Array.isArray(messages)) {
    return undefined;
  }
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const raw = messages[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      continue;
    }
    const message = raw as Record<string, unknown>;
    if (message.role !== 'user' || message.kind === 'context') {
      continue;
    }
    const text = messageContentText(message.content);
    return typeof text === 'string' && text.trim().length > 0 ? text : undefined;
  }
  return undefined;
}
export interface GraphOpts {
  agent: AgentDefinition;
  steerMessages?: () => Promise<SteerMessage[]>;
  ackSteerMessages?: (itemIds: string[]) => Promise<void>;
  input: unknown;
  state: RuntimeState;
  runId?: string;
  permissions?: PermissionMap;
  paths?: PathsConfig;
  permissionGrants?: PermissionGrantsPort;
  autoMode?: AutoModePort;
  contentGuard?: ContentGuardPort;
  models: ProviderConfig[] | ModelsPort;
  toolRegistry: Map<string, ToolDefinition>;
  plan: Plan;
  toolMessages: 'barrier' | 'ordered';
  mergeState?: MergeStateFn;
  signal?: AbortSignal;
  resumePayload?: unknown;
  resumeInterruptId?: string;
  resumeNote?: string;
  startNodeId?: string;
  outputHint?: unknown;
  notes?: LlmNoteProvider[];
  capabilityNotes?: LlmNoteProvider[];
  packOutputs?: PackRunMap;
  capabilitySet?: CapabilitySet;
  universe?: CapabilityUniverse;
  liveCapabilities?: LiveCapabilitySource;
  liveCapabilityRevision?: number;
  skills?: SkillRegistry;
  env?: Record<string, string>;
  hooks?: HookEmitCtx;
  rejected?: boolean;
  inputRecorded?: boolean;
  stream?: {
    chunkIntervalMs?: number;
    chunkSize?: number;
  };
  agents: AgentsResolve;
  childJournal?: (spawnId: string, ev: Event) => void;
  ensureChildRun?: (
    spawnId: string,
    agentId: string,
    agentName?: string,
    runtimeOnly?: boolean,
  ) => Promise<void>;
  childRunner?: ChildRunner;
  childAborts?: ChildAbortRegistry;
  backgroundSpawns?: BackgroundSpawnRegistry;
  backgroundReport?: (input: BackgroundReportInput) => void;
  runControl?: RunToolControl;
  awaitGuard?: (wakeKey: string) => string | null | Promise<string | null>;
  steerFor?: (runId: string) => Promise<SteerMessage[]>;
  compactionRequest?: CompactionRequestChannel;
  settleCompactionRequest?: CompactionRequestSettle;
  compactOnly?: boolean;
  placement?: NodePlacement;
  headless?: boolean;
  osSandbox?: SandboxPolicy;
  mapContext?: {
    item: unknown;
    index: number;
  };
  logger?: Logger;
  channelNote?: string;
  channelFacts?: string;
  contextNote?: string;
  contextEntries?: ContextFileRunEntry[];
  process?: ProcessJobTarget;
  fileAccess?: FileAccessPolicy;
  delegatedAccessFor?: DelegatedAccessResolver;
  delegatedApprovals?: DelegatedApprovalPort;
  runtime?: RuntimePromptInfo;
  modelGate?: ModelGatePorts;
  stallWatchdog?: {
    windowMs?: number;
    maxRestarts?: number;
  };
}
function graphSlots(
  opts: GraphOpts,
  st: Record<string, unknown>,
  input: unknown,
  output: unknown,
): Slots {
  const slots: Slots = {
    input,
    state: st,
    output,
    resume: st.$resume ?? null,
  };
  if (opts.mapContext) {
    slots.item = opts.mapContext.item;
    slots.index = opts.mapContext.index;
  }
  return slots;
}
async function resolveFallbackBindings(
  agent: AgentDefinition,
  models: ProviderConfig[] | ModelsPort,
): Promise<ModelBinding[]> {
  const fallbacks = agent.fallback;
  if (!fallbacks || fallbacks.length === 0) {
    return [];
  }
  const bindings: ModelBinding[] = [];
  for (const ref of fallbacks) {
    if (isPort(models)) {
      const coords = resolveModelForPort(ref, agent);
      if (!coords) {
        continue;
      }
      try {
        bindings.push(await (models as ModelsPort).get(coords.provider, coords.model));
      } catch {}
    } else {
      const result = findBind(models as ProviderConfig[], ref, agent);
      if (result?.binding) {
        bindings.push(result.binding);
      }
    }
  }
  return bindings;
}
interface RouteModelCoords {
  provider: string;
  model: string;
}
type RouteModelSource = 'node' | 'org-decision' | 'agent';
interface RouteModelTarget {
  coords: RouteModelCoords | null;
  source: RouteModelSource;
}
type RouteUnresolvedReason = 'no-answer' | 'below-confidence' | 'invalid-route';
interface RouteUnresolvedContext {
  nodeId: string;
  model: string;
  kind: ModelKind;
  reason: RouteUnresolvedReason;
  minConfidence?: number;
}
async function orgDecisionCoords(
  models: ProviderConfig[] | ModelsPort,
): Promise<RouteModelCoords | undefined> {
  if (isPort(models)) {
    try {
      return await models.decisionModel?.();
    } catch {
      return undefined;
    }
  }
  for (const provider of models) {
    if (provider.enabled === false) {
      continue;
    }
    const decision = provider.models.find((item) => item.kind === 'decision');
    if (decision) {
      return { provider: provider.name, model: decision.name };
    }
  }
  return undefined;
}
async function routeModelTarget(
  models: ProviderConfig[] | ModelsPort,
  ref: string | RouteModelCoords | undefined,
  agent: AgentDefinition,
): Promise<RouteModelTarget> {
  if (ref === ORG_DECISION_MODEL_REF) {
    const coords = await orgDecisionCoords(models);
    return { coords: coords ?? null, source: 'org-decision' };
  }
  if (ref !== undefined) {
    return { coords: resolveModelForPort(ref, agent), source: 'node' };
  }
  return { coords: resolveModelForPort(undefined, agent), source: 'agent' };
}
function routeFailureCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && code.length > 0) {
    return code;
  }
  if (isProviderError(error)) {
    return providerErrorCode(error);
  }
  return 'route_failed';
}
async function loadRouteBinding(
  models: ProviderConfig[] | ModelsPort,
  coords: RouteModelCoords,
  agent: AgentDefinition,
): Promise<ModelBinding | null> {
  if (isPort(models)) {
    try {
      return await models.get(coords.provider, coords.model);
    } catch {
      return null;
    }
  }
  return findBind(models, coords, agent)?.binding ?? null;
}
function routeUnresolvedTail(reason: RouteUnresolvedReason, minConfidence?: number): string {
  if (reason === 'no-answer') {
    return 'returned no answer; adjust the node instruction or attach another decision model';
  }
  if (reason === 'below-confidence') {
    return `answered below min confidence ${minConfidence}; lower Min confidence or improve the instruction`;
  }
  return 'did not answer with a valid route; adjust the instruction or use a decision model';
}
function routeUnresolvedError(context: RouteUnresolvedContext): Error {
  const head = `route_unresolved: node "${context.nodeId}" model "${context.model}" (${context.kind})`;
  const tail = routeUnresolvedTail(context.reason, context.minConfidence);
  return Object.assign(new Error(`${head} ${tail}`), { code: 'route_unresolved' });
}
interface GraphTraceCompletionInput {
  node: Node;
  nodeId: string;
  durationMs: number;
  output: unknown;
  model: string | undefined;
  status?: 'ok' | 'waiting';
}
function graphTraceCompletedPayload(input: GraphTraceCompletionInput): Record<string, unknown> {
  const { node, nodeId, durationMs, output, model, status = 'ok' } = input;
  const payload: Record<string, unknown> = {
    phase: 'node.completed',
    nodeId,
    nodeType: node.type,
    status,
    durationMs,
  };
  if (model !== undefined) {
    payload.model = model;
  }
  if (node.type === 'control:route') {
    const out = output && typeof output === 'object' ? (output as Record<string, unknown>) : {};
    payload.route = typeof out.route === 'string' ? out.route : null;
    if (typeof out.confidence === 'number') {
      payload.confidence = out.confidence;
    }
    if (out.fallback === true) {
      payload.fallback = true;
      const err = out.error as Record<string, unknown> | undefined;
      if (typeof err?.message === 'string') {
        payload.error = err.message;
      }
    }
  }
  return payload;
}
export async function* startGraph(opts: GraphOpts): AsyncIterable<Event> {
  let agent = opts.agent;
  let plan = opts.plan;
  let input = opts.input;
  let toolRegistry = opts.toolRegistry;
  let inputRecorded = opts.inputRecorded === true;
  let capabilitySet = opts.capabilitySet;
  let capabilityNotes: LlmNoteProvider[] = opts.capabilityNotes ?? [];
  let caps = selectPackOutputs(agent, opts.packOutputs ?? new Map());
  let universe = opts.universe;
  let skills = opts.skills;
  let liveRevision: number | undefined = opts.liveCapabilityRevision;
  let liveVersions: Record<string, string | number> | undefined;
  printPackDiagnostics(caps.diagnostics, opts.logger);
  const loaded = await opts.state.load();
  const runId = loaded?.runId ?? opts.runId ?? crypto.randomUUID();
  const excludedMediaPaths = new Map<string, { reason: string; untilTurn: number }>();
  let seq = loaded?.sequence ?? 0;
  const st: Record<string, unknown> = loaded
    ? { ...(loaded.state as Record<string, unknown>) }
    : {};
  if (!loaded && agent.state?.initial) {
    const sl0 = { input, state: {} as Record<string, unknown>, output: null, resume: null };
    for (const [k, v] of Object.entries(agent.state.initial)) {
      if (typeof v === 'string' && v.trim().startsWith('$')) {
        st[k] = evalExpr(v, sl0);
      } else {
        st[k] = v as unknown;
      }
    }
  }
  const startId = Object.entries(plan.nodes).find(([, n]) => n.type === 'core:start')?.[0];
  if (!startId) {
    throw Object.assign(new Error('missing start'), { code: 'start_count' });
  }
  let cur = startId;
  const isResumable =
    loaded?.status === 'needs_input' ||
    loaded?.status === 'running' ||
    loaded?.status === 'waiting';
  if (isResumable && loaded?.cursor) {
    const curAny = loaded.cursor as {
      currentNodeId?: string;
      nodes?: Record<
        string,
        {
          phase: string;
        }
      >;
    };
    if (typeof curAny.currentNodeId === 'string') {
      cur = curAny.currentNodeId;
    } else if (curAny.nodes) {
      const e = Object.entries(curAny.nodes).find(([, v]) => v.phase === 'executing');
      if (e) {
        cur = e[0];
      }
    }
  }
  let entryPending = false;
  let entryResumeActive = false;
  const traceOn = opts.agent.observability?.graphTrace === true && opts.mapContext === undefined;
  let traceStartedAt = 0;
  let traceModel: string | undefined;
  let compactionNote: LlmNote | undefined;
  let pressureNoted = false;
  const compactionGuard: CompactionGuard = { consecutiveFailures: 0, completedSteps: [] };
  let lengthCuts = 0;
  const lengthCutLimit = lengthCutLimitOf(agent);
  const overflowCompactionEnabled = agent.compaction?.spec?.overflowCompaction !== false;
  const compactionCtx = (
    binding: ModelBinding,
    modelGeneration?: AgentGenerationSettings,
  ): CompactionPassContext => ({
    agent,
    state: st,
    sessionId: opts.state.sessionId,
    binding,
    ...(modelGeneration === undefined ? {} : { modelGeneration }),
    models: opts.models,
    toolRegistry,
    paths: opts.paths,
    signal: opts.signal ?? new AbortController().signal,
    logger: opts.logger,
    hooks,
    guard: compactionGuard,
    step: steps,
    modelGate: opts.modelGate,
  });
  const loopGuard = createLoopGuardState();
  const pollGuard = createPollGuard();
  if (opts.startNodeId && (opts.resumePayload !== undefined || opts.rejected === true)) {
    cur = opts.startNodeId;
    if (opts.rejected) {
      delete st.$resume;
    } else {
      st.$resume = opts.resumePayload;
    }
    entryPending = true;
  }
  const interruptSource = loaded?.cursor?.interrupt?.source;
  let output: unknown =
    opts.startNodeId === undefined ? (loaded?.output ?? null) : (opts.outputHint ?? null);
  const hooks = resolveHookCtx(opts.hooks, {
    sessionId: opts.state.sessionId,
    runId,
    agentId: agent.id,
    threadId: opts.state.sessionId,
    cwd: opts.paths?.cwd ?? '',
  });
  const hookNotes: LlmNote[] = [];
  const contextNoteErrors: string[] = [];
  const sessionStart = await emitHook(hooks, 'SessionStart', {
    source: isResumable ? 'resume' : 'startup',
  });
  const sessionStartContext = hookContextText(sessionStart);
  if (sessionStartContext !== undefined) {
    hookNotes.push({ tag: 'hooks', text: sessionStartContext });
  }
  let steps = isResumable ? (loaded?.cursor?.budget?.steps ?? 0) : 0;
  let tokens = isResumable ? (loaded?.cursor?.budget?.tokens ?? 0) : 0;
  const t0 = isResumable ? (loaded?.cursor?.budget?.startedAt ?? Date.now()) : Date.now();
  let stops = isResumable ? (loaded?.cursor?.budget?.stops ?? 0) : 0;
  let memoryWrites = isResumable ? (loaded?.cursor?.budget?.memoryWrites ?? 0) : 0;
  let nudges = isResumable ? (loaded?.cursor?.budget?.nudges ?? 0) : 0;
  let stopAttempts = isResumable ? (loaded?.cursor?.stopAttempts ?? 0) : 0;
  let lastLlmNodeId: string | undefined = isResumable ? loaded?.cursor?.lastLlmNodeId : undefined;
  let extend: BudgetExtension | undefined = isResumable
    ? loaded?.cursor?.budget?.extend
    : undefined;
  let deadlineAt: number | undefined = isResumable ? loaded?.cursor?.budget?.deadlineAt : undefined;
  let lastMsg: string | undefined;
  const nodeSteps = new Map<string, number>();
  let agentJson = JSON.stringify(agent);
  let orderJson = JSON.stringify(plan.order);
  const ctx = (): SnapCtx => ({
    sessionId: opts.state.sessionId,
    runId,
    seq,
    agentJson,
    orderJson,
    input,
    state: st,
    output,
    cur,
    steps,
    tokens,
    startedAt: t0,
    nodeStep: nodeSteps.get(cur) ?? 0,
    stops,
    memoryWrites,
    nudges,
    extend,
    deadlineAt,
    ...(lastLlmNodeId !== undefined ? { lastLlmNodeId } : {}),
    stopAttempts,
  });
  const commit = async (
    status: string,
    type: string,
    kind: 'recorded' | 'intent' = 'recorded',
    metadata?: Record<string, unknown>,
  ): Promise<Event> => {
    seq += 1;
    const ev: Event = { ...mkEv(ctx(), type), agentId: agent.id };
    ev.metadata = { ...(ev.metadata as Record<string, unknown>), ...(metadata ?? {}), engSeq: seq };
    await opts.state.commit({ ...mkSnap(ctx(), status), sequence: seq }, [ev], {
      kind,
      sequence: seq,
    });
    return ev;
  };
  function budgetState(): BudgetState {
    return {
      budget: agent.budget,
      steps,
      tokens,
      startedAt: t0,
      extend,
      deadlineAt,
    };
  }
  function overBudget(): BudgetOver | null {
    return budgetOver(budgetState(), Date.now());
  }
  function noteContextOf(nodeId: string): LlmNoteContext {
    return {
      agentId: agent.id,
      runId,
      sessionId: opts.state.sessionId,
      nodeId,
      steps,
      state: st,
      permissions: opts.permissions,
      userText: typeof input === 'string' ? input : latestUserMessageText(st.messages),
    };
  }
  function budgetSource(): BudgetSource {
    return opts.headless === true ? 'parent' : 'own';
  }
  function budgetPolicyOf(): BudgetPolicyNote | undefined {
    if (agent.budget === undefined) {
      return undefined;
    }
    return {
      policy: opts.headless === true ? 'error' : (agent.budget.policy ?? 'error'),
      extendDefaultPct: agent.budget.extendDefaultPct ?? DEFAULT_EXTEND_PERCENT,
    };
  }
  function builtinContextNotes(): ContextNoteSnapshot[] {
    const out: ContextNoteSnapshot[] = [];
    if (opts.channelFacts) {
      out.push({ kind: 'channel', notes: [{ tag: 'channel', text: opts.channelFacts }] });
    }
    const left = budgetLeftForPrompt();
    if (left) {
      out.push({
        kind: 'budget_policy',
        notes: [budgetPolicyNote(left, budgetSource(), budgetPolicyOf())],
      });
    }
    if (hookNotes.length > 0) {
      out.push({
        kind: 'hooks',
        notes: [{ tag: 'hooks', text: hookNotes.map((note) => note.text).join('\n') }],
      });
    }
    return out;
  }
  async function collectContextNotes(
    noteCtx: LlmNoteContext,
    refresh?: 'turn' | 'run',
  ): Promise<ContextNoteSnapshot[]> {
    const providers = [
      ...(opts.notes ?? []),
      ...capabilityNotes,
      ...caps.enabled.flatMap((c) => c.notes),
    ];
    const out: ContextNoteSnapshot[] = [];
    for (const provider of providers) {
      const kind = provider.contextKind;
      if (kind === undefined) {
        continue;
      }
      if (refresh === 'run' && provider.contextRefresh !== 'run') {
        continue;
      }
      try {
        const notes = await provider(noteCtx);
        out.push({ kind, notes: await screenMemoryFactNotes(opts.contentGuard, notes) });
      } catch (e) {
        contextNoteErrors.push(`${noteCtx.nodeId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return out;
  }
  async function* commitContextChanges(
    snapshots: readonly ContextSnapshot[],
  ): AsyncGenerator<Event> {
    const messages = Array.isArray(st.messages) ? (st.messages as unknown[]) : [];
    if (!Array.isArray(st.messages)) {
      st.messages = messages;
    }
    const changes = diffContextSnapshots(messages, snapshots);
    for (const change of changes) {
      const message = contextMessageOf(change);
      messages.push(message);
      const ev = await commit('running', EVENT_TYPES.CONTEXT, 'recorded', {
        kind: change.kind,
        text: change.text,
        hash: change.hash,
        ...(change.supersedes ? { supersedes: true } : {}),
      });
      stampMessageSource(message, sourceOfEvent(ev));
      yield ev;
    }
  }
  async function* emitContextEvents(): AsyncGenerator<Event> {
    const skillsPolicy = universe?.skillsPolicy;
    const skillsEnabled = universe?.skillsEnabled !== false;
    const openAccess = skillsPolicy === 'open';
    const packOutputs = [
      ...(capabilitySet?.packOutputs?.values() ?? opts.packOutputs?.values() ?? []),
    ];
    const registry =
      skills === undefined
        ? undefined
        : effectiveSkillRegistry(agent, skills, packOutputs, { openAccess });
    const contextNotes = [
      ...(await collectContextNotes(noteContextOf(cur))),
      ...builtinContextNotes(),
    ];
    const cwd = opts.paths?.cwd;
    const snapshots = await buildContextSnapshots({
      agent,
      state: st,
      ...(registry === undefined ? {} : { skills: registry }),
      skillsEnabled,
      toolRegistry,
      contextNotes,
      ...(cwd !== undefined && cwd.trim().length > 0
        ? {
            workingDirectory: {
              path: cwd,
              ...(opts.runtime === undefined ? {} : { kind: opts.runtime.primaryKind }),
            },
          }
        : {}),
    });
    yield* commitContextChanges(snapshots);
  }
  async function* syncRunContextEvents(): AsyncGenerator<Event> {
    const notes = [
      ...(await collectContextNotes(noteContextOf(cur), 'run')),
      ...builtinContextNotes(),
    ];
    const snapshots = notes.map((entry) => contextNoteSnapshot(entry.kind, entry.notes));
    yield* commitContextChanges(snapshots);
  }
  function usageTokensOf(usage: unknown): number {
    if (!usage || typeof usage !== 'object') {
      return 0;
    }
    const u = usage as Record<string, unknown>;
    if (typeof u.totalTokens === 'number' && Number.isFinite(u.totalTokens)) {
      return u.totalTokens;
    }
    const inputTokens =
      typeof u.inputTokens === 'number' && Number.isFinite(u.inputTokens) ? u.inputTokens : 0;
    const outputTokens =
      typeof u.outputTokens === 'number' && Number.isFinite(u.outputTokens) ? u.outputTokens : 0;
    return inputTokens + outputTokens;
  }
  async function budgetStop(over: BudgetOver): Promise<{ event: Event; stop: boolean }> {
    if (closingPhase === 'pending') {
      return {
        event: await commit('budget_exceeded', 'run.failed', 'recorded', {
          code: 'budget_exceeded',
          message: `budget exhausted: ${over.kind} limit ${over.limit}, used ${over.used}`,
          kind: over.kind,
          limit: over.limit,
          used: over.used,
        }),
        stop: true,
      };
    }
    if (
      agent.budget?.closeOnExhaustion === true &&
      closingPhase === 'none' &&
      Object.values(plan.nodes).some((n) => n.type === 'llm:generate')
    ) {
      closingPhase = 'pending';
      closingSuppressions = 0;
      return {
        event: await commit('running', 'budget.closing', 'recorded', {
          kind: over.kind,
          limit: over.limit,
          used: over.used,
        }),
        stop: false,
      };
    }
    const policy = opts.headless === true ? 'error' : (agent.budget?.policy ?? 'error');
    if (policy === 'ask') {
      stops += 1;
      const interruptId = budgetInterruptId(runId, cur, stops);
      const extendDefault = defaultExtension(budgetState(), over.kind);
      delete st.$resume;
      const resumeSchema = {
        type: 'object',
        properties: {
          approved: { type: 'boolean' },
          reason: { type: 'string' },
          extend: { type: 'integer', minimum: 1 },
          close: { type: 'boolean' },
        },
      } as JsonSchema;
      const snap = mkSnap(ctx(), 'needs_input');
      snap.cursor.interrupt = {
        interruptId,
        reason: budgetReason(over),
        resumeSchema,
        nodeId: cur,
        source: 'budget',
        output,
        budgetKind: over.kind,
        budgetLimit: over.limit,
        budgetUsed: over.used,
        budgetExtendDefault: extendDefault,
      };
      seq += 1;
      const ev: Event = { ...mkEv(ctx(), EVENT_TYPES.INTERRUPT_TRIGGERED), agentId: agent.id };
      ev.metadata = {
        interruptId,
        reason: budgetReason(over),
        resumeSchema,
        source: 'budget',
        kind: over.kind,
        limit: over.limit,
        used: over.used,
        extendDefault,
      };
      await opts.state.commit(snap, [ev], { kind: 'recorded', sequence: seq });
      return { event: ev, stop: true };
    }
    return {
      event: await commit('budget_exceeded', 'run.failed', 'recorded', {
        code: 'budget_exceeded',
        message: `budget exhausted: ${over.kind} limit ${over.limit}, used ${over.used}`,
        kind: over.kind,
        limit: over.limit,
        used: over.used,
      }),
      stop: true,
    };
  }
  async function repairBeforeExit(): Promise<Event[]> {
    const msgs = st.messages;
    if (!Array.isArray(msgs)) {
      return [];
    }
    const out: Event[] = [];
    for (const dangling of repairDanglingToolCalls(msgs)) {
      const ev = await commit('running', 'tool.skipped', 'recorded', {
        toolCallId: dangling.toolCallId,
        name: dangling.name,
        output: 'run ended before tool execution; no result recorded',
      });
      stampToolSource(st.messages, dangling.toolCallId, toolSourceOf(ev));
      out.push(ev);
    }
    return out;
  }
  const MAX_CLOSING_SUPPRESSIONS = 2;
  let closingArmed = false;
  let wrapSuppressions = 0;
  let closingSuppressions = 0;
  let closingPhase: 'none' | 'pending' | 'done' = 'none';
  let closingReason: 'budget' | 'length' = 'budget';
  let closingReport = '';
  function isSandboxWrap(): boolean {
    if (opts.headless !== true || wrapSuppressions >= 2) {
      return false;
    }
    if (Object.values(plan.nodes).every((n) => n.type !== 'llm:generate')) {
      return false;
    }
    wrapSuppressions += 1;
    closingArmed = true;
    return true;
  }
  function suppressBudgetStop(): boolean {
    if (closingPhase === 'pending') {
      if (closingSuppressions >= MAX_CLOSING_SUPPRESSIONS) {
        return false;
      }
      closingSuppressions += 1;
      return true;
    }
    return isSandboxWrap();
  }
  function wrapDue(): boolean {
    if (closingPhase === 'pending') {
      return true;
    }
    if (opts.headless !== true || agent.budget === undefined) {
      return false;
    }
    if (closingArmed) {
      return true;
    }
    const b = agent.budget;
    return b.maxSteps !== undefined && b.maxSteps - steps <= 1;
  }
  function budgetLeftForPrompt(): BudgetLeft | undefined {
    return budgetLeft(budgetState(), Date.now());
  }
  function finishesAfterAnswer(nodeId: string): boolean {
    if (output === null || typeof output !== 'object') {
      return false;
    }
    const rec = output as { finishReason?: unknown; toolCalls?: unknown };
    if (Array.isArray(rec.toolCalls) && rec.toolCalls.length > 0) {
      return false;
    }
    if (rec.finishReason === 'tool-calls' || rec.finishReason === 'length') {
      return false;
    }
    try {
      const matched = matchOutgoingEdge(
        plan.edgesByFrom.get(nodeId) ?? [],
        graphSlots(opts, st, input, output),
      );
      return matched !== undefined && plan.nodes[matched.to]?.type === 'core:end';
    } catch {
      return false;
    }
  }
  async function refreshLiveCapabilities(): Promise<void> {
    const source = opts.liveCapabilities;
    if (source === undefined || opts.mapContext !== undefined) {
      return;
    }
    const live = await source.current();
    if (liveRevision !== undefined && live.revision === liveRevision) {
      if (liveVersions === undefined && live.versions !== undefined) {
        liveVersions = live.versions;
      }
      return;
    }
    liveRevision = live.revision;
    liveVersions = live.versions;
    if (live.skills !== undefined) {
      skills = live.skills;
    }
    const base = universe;
    if (base === undefined) {
      return;
    }
    universe = {
      ...base,
      baseRegistry: live.baseRegistry,
      registrations: live.packRegistrations,
      ...(live.skills !== undefined ? { fsSkills: live.skills } : {}),
      ...(live.skillsPolicy !== undefined ? { skillsPolicy: live.skillsPolicy } : {}),
      ...(live.skillsEnabled !== undefined ? { skillsEnabled: live.skillsEnabled } : {}),
    };
    capabilitySet = resolveCapabilitySet(agent, universe);
    toolRegistry = projectToolRegistry(capabilitySet.registry);
    bindCapabilitySetTools(agent, capabilitySet, toolRegistry, skills);
    capabilityNotes = capabilityNoteProviders(capabilitySet);
    caps = selectPackOutputs(agent, capabilitySet.packOutputs);
  }
  while (true) {
    entryResumeActive = false;
    await refreshLiveCapabilities();
    if (opts.signal?.aborted) {
      for (const ev of await repairBeforeExit()) {
        yield ev;
      }
      const e = await commit('cancelled', 'run.cancelled');
      yield e;
      break;
    }
    const node = plan.nodes[cur] as Node | undefined;
    if (!node) {
      const e = await commit('failed', 'run.failed');
      yield e;
      throw Object.assign(new Error(`unknown node ${cur}`), { code: 'no_matching_edge' });
    }
    const slots = graphSlots(opts, st, input, output);
    if (entryPending && cur === opts.startNodeId) {
      entryPending = false;
      entryResumeActive = true;
      if (
        interruptSource === 'budget' &&
        (opts.rejected === true || isApprovedFalse(opts.resumePayload))
      ) {
        for (const ev of await repairBeforeExit()) {
          yield ev;
        }
        const e = await commit('cancelled', 'run.cancelled', 'recorded', {
          reason: 'budget_exceeded',
        });
        yield e;
        break;
      }
      if (interruptSource === 'budget') {
        const kind = loaded?.cursor?.interrupt?.budgetKind ?? 'steps';
        const resume = budgetResumeOf(opts.resumePayload);
        if (resume.close) {
          for (const ev of await repairBeforeExit()) {
            yield ev;
          }
          closingPhase = 'pending';
          closingSuppressions = 0;
          const e = await commit('running', 'budget.closing', 'recorded', { kind });
          yield e;
        } else {
          const amount = resume.extend ?? loaded?.cursor?.interrupt?.budgetExtendDefault ?? 1;
          const next = extendState(budgetState(), kind, amount, Date.now());
          extend = next.extend;
          deadlineAt = next.deadlineAt;
          const e = await commit('running', 'budget.extended', 'recorded', {
            kind,
            amount,
            limit: budgetLimitOf(next, kind),
            used: budgetUsedOf(next, kind, Date.now()),
          });
          yield e;
        }
      }
      if (interruptSource === 'tool_wait' && node.type === 'tool:call') {
        const timedOut =
          opts.resumePayload !== undefined &&
          typeof opts.resumePayload === 'object' &&
          opts.resumePayload !== null &&
          (
            opts.resumePayload as {
              timedOut?: unknown;
            }
          ).timedOut === true;
        const cause = (opts.resumePayload as { cause?: unknown } | undefined)?.cause;
        let source: 'timer' | 'respond' | 'signal' | 'message' = 'respond';
        if (cause === 'signal') {
          source = 'signal';
        } else if (cause === 'timer') {
          source = 'timer';
        } else if (cause === 'message') {
          source = 'message';
        }
        yield await commit('running', 'wait.resumed', 'recorded', {
          nodeId: cur,
          timedOut,
          source,
        });
      }
      if (isSkippedEntry(node.type, opts.rejected, interruptSource)) {
        st.$resume = opts.rejected ? null : opts.resumePayload;
        if (node.type === 'control:wait') {
          const timedOut =
            opts.resumePayload !== undefined &&
            typeof opts.resumePayload === 'object' &&
            opts.resumePayload !== null &&
            (
              opts.resumePayload as {
                timedOut?: unknown;
              }
            ).timedOut === true;
          const cause = (opts.resumePayload as { cause?: unknown } | undefined)?.cause;
          let source: 'timer' | 'respond' | 'signal' | 'message' = 'respond';
          if (cause === 'signal') {
            source = 'signal';
          } else if (cause === 'timer' || interruptSource === 'timer') {
            source = 'timer';
          } else if (cause === 'message') {
            source = 'message';
          }
          yield await commit('running', 'wait.resumed', 'recorded', {
            nodeId: cur,
            timedOut,
            source,
          });
        }
        const edgeSlots = graphSlots(opts, st, input, output);
        let matched: ReturnType<typeof matchOutgoingEdge>;
        try {
          matched = matchOutgoingEdge(plan.edgesByFrom.get(cur) ?? [], edgeSlots);
        } catch (err) {
          const e = await commit('failed', 'run.failed');
          yield e;
          throw err;
        }
        if (!matched) {
          const e = await commit('failed', 'run.failed');
          yield e;
          throw Object.assign(new Error('no_matching_edge'), { code: 'no_matching_edge' });
        }
        if (traceOn) {
          yield await commit('running', 'graph.trace', 'recorded', {
            phase: 'edge',
            fromNodeId: cur,
            toNodeId: matched.to,
            ...(matched.when !== undefined ? { when: matched.when } : {}),
          });
        }
        cur = matched.to;
        delete st.$resume;
        if (interruptSource !== 'budget') {
          nodeSteps.set(cur, (nodeSteps.get(cur) ?? 0) + 1);
          steps += 1;
        }
        const over = overBudget();
        if (over && !suppressBudgetStop()) {
          const outcome = await budgetStop(over);
          yield outcome.event;
          if (outcome.stop) {
            break;
          }
        }
        continue;
      }
    }
    if (traceOn) {
      traceStartedAt = Date.now();
      traceModel = undefined;
      yield await commit('running', 'graph.trace', 'recorded', {
        phase: 'node.started',
        nodeId: cur,
        nodeType: node.type,
      });
    }
    await emitHook(hooks, 'NodeStart', { node: { id: cur, type: node.type } });
    if (node.type === 'core:start') {
      output = { input };
      if (input && typeof input === 'object') {
        const inpAny = input as Record<string, unknown>;
        const msgKey = 'messages';
        const normalized = normalizeInputAttachments(input);
        const hasUserContent = Boolean(normalized.text || normalized.attachments);
        if (hasUserContent) {
          let arr = st[msgKey] as unknown[] | undefined;
          if (!Array.isArray(arr)) {
            const m = inpAny.messages;
            arr = Array.isArray(m) ? [...(m as unknown[])] : [];
            st[msgKey] = arr;
          }
          const content = `${normalized.quote ? quoteBlockText(normalized.quote) : ''}${normalized.text ?? ''}`;
          const ups = await emitHook(hooks, 'UserPromptSubmit', { message: content });
          if (ups?.blocked) {
            const e = await commit('failed', 'run.failed', 'recorded', {
              code: 'user_prompt_blocked',
              message: ups.blocked.reason,
            });
            yield e;
            break;
          }
          const upsContext = hookContextText(ups);
          const hookPrefix = upsContext !== undefined ? `[hooks]\n${upsContext}\n\n` : '';
          const userMsg: Record<string, unknown> = {
            role: 'user',
            content: `${hookPrefix}${content}`,
          };
          if (normalized.attachments) {
            userMsg.attachments = normalized.attachments;
          }
          if (normalized.origin) {
            userMsg.origin = normalized.origin;
          }
          arr.push(userMsg);
          if (!inputRecorded) {
            const meta: Record<string, unknown> = {};
            if (normalized.text) {
              meta.text = normalized.text;
            }
            if (normalized.attachments) {
              meta.attachments = normalized.attachments;
            }
            if (normalized.origin) {
              meta.origin = normalized.origin;
            }
            if (normalized.quote) {
              meta.quote = normalized.quote;
            }
            if (normalized.mentionedActorIds) {
              meta.mentionedActorIds = normalized.mentionedActorIds;
            }
            const ue = await commit('running', 'user.message', 'recorded', meta);
            yield ue;
            stampFromEvent(userMsg, ue, 'user');
          } else {
            stampMessageSource(userMsg, null);
          }
        } else if (Array.isArray(inpAny.messages) && !Array.isArray(st[msgKey])) {
          st[msgKey] = [...(inpAny.messages as unknown[])];
        }
      } else if (typeof input === 'string' && input) {
        const msgKey = 'messages';
        let arr = st[msgKey] as unknown[] | undefined;
        if (!Array.isArray(arr)) {
          arr = [];
          st[msgKey] = arr;
        }
        const ups = await emitHook(hooks, 'UserPromptSubmit', { message: input });
        if (ups?.blocked) {
          const e = await commit('failed', 'run.failed', 'recorded', {
            code: 'user_prompt_blocked',
            message: ups.blocked.reason,
          });
          yield e;
          break;
        }
        const upsContext = hookContextText(ups);
        const hookPrefix = upsContext !== undefined ? `[hooks]\n${upsContext}\n\n` : '';
        const userMsg: Record<string, unknown> = { role: 'user', content: `${hookPrefix}${input}` };
        arr.push(userMsg);
        if (!inputRecorded) {
          const ue = await commit('running', 'user.message', 'recorded', { text: input });
          yield ue;
          stampFromEvent(userMsg, ue, 'user');
        } else {
          stampMessageSource(userMsg, null);
        }
      }
      yield* emitContextEvents();
      const e = await commit('running', 'node.completed');
      yield e;
    } else if (node.type === 'core:end') {
      const msgsForRepair = st.messages;
      if (Array.isArray(msgsForRepair)) {
        for (const dangling of repairDanglingToolCalls(msgsForRepair)) {
          const ev = await commit('running', 'tool.skipped', 'recorded', {
            toolCallId: dangling.toolCallId,
            name: dangling.name,
            output: 'run ended before tool execution; no result recorded',
          });
          yield ev;
          stampToolSource(st.messages, dangling.toolCallId, toolSourceOf(ev));
        }
      }
      const droppedNote = droppedControlQueueNote(st);
      if (droppedNote !== null) {
        appendAssistantNote(st, undefined, droppedNote);
        clearQueuedMap(st);
        clearQueuedSpawns(st);
        yield await commit('running', 'control.dropped', 'recorded', { note: droppedNote });
      }
      const stopOutcome = await emitHook(hooks, 'Stop', { stop_attempt: stopAttempts });
      const stopEffect = hookStopEffect(stopOutcome);
      if (stopEffect !== undefined) {
        const reason = stopEffect.reason ?? 'stopped by hook';
        const stopped = await commit('completed', 'run.completed', 'recorded', {
          text: reason,
          stoppedByHook: true,
        });
        yield stopped;
        break;
      }
      const blockEffect = hookBlockEffect(stopOutcome);
      if (blockEffect !== undefined) {
        const maxStopAttempts = agent.maxStopAttempts ?? DEFAULT_MAX_STOP_ATTEMPTS;
        const reason = blockEffect.reason || 'blocked by stop hook';
        if (stopAttempts < maxStopAttempts && lastLlmNodeId !== undefined) {
          stopAttempts += 1;
          const message: Record<string, unknown> = {
            role: 'user',
            content: stopHookBlockMessage(reason, stopAttempts, maxStopAttempts),
          };
          stampMessageSource(message, null);
          const msgs = st.messages;
          if (Array.isArray(msgs)) {
            msgs.push(message);
          } else {
            st.messages = [message];
          }
          cur = lastLlmNodeId;
          continue;
        }
        yield await commit('running', EVENT_TYPES.HOOK_STOP_EXHAUSTED, 'recorded', {
          reason,
          attempts: stopAttempts,
          maxStopAttempts,
        });
      }
      const policy = agent.memoryPolicy;
      const gate = enforceNudge({
        enforce: policy?.enforce ?? DEFAULT_MEMORY_POLICY.enforce,
        level: agent.level ?? '',
        closing: wrapDue(),
        memoryWrites,
        steps,
        nudges,
        minSteps: policy?.minSteps ?? DEFAULT_MEMORY_POLICY.minSteps,
        maxNudges: policy?.maxNudges ?? DEFAULT_MEMORY_POLICY.maxNudges,
      });
      if (gate && lastLlmNodeId !== undefined) {
        const remindText = hookRemindEffect(stopOutcome)?.text ?? MEMORY_REMIND_DEFAULT;
        const message: Record<string, unknown> = {
          role: 'user',
          content: `[memory]\n${remindText}`,
        };
        stampMessageSource(message, null);
        const msgs = st.messages;
        if (Array.isArray(msgs)) {
          msgs.push(message);
        } else {
          st.messages = [message];
        }
        nudges += 1;
        cur = lastLlmNodeId;
        continue;
      }
      let fin: unknown = output;
      if (typeof node.output === 'string') {
        try {
          fin = evalExpr(node.output, slots);
        } catch {
          fin = node.output;
        }
      } else if (node.output !== undefined) {
        fin = node.output;
      } else {
        const msgs = st.messages as unknown[] | undefined;
        if (Array.isArray(msgs) && msgs.length > 0) {
          fin = msgs[msgs.length - 1];
        }
      }
      output = fin;
      let doneText: string | undefined;
      if (typeof fin === 'object' && fin !== null && 'content' in fin) {
        doneText = String(
          (
            fin as {
              content: unknown;
            }
          ).content ?? '',
        );
      } else if (typeof fin === 'string') {
        doneText = fin;
      } else if (
        typeof (
          fin as {
            text?: unknown;
          }
        )?.text === 'string'
      ) {
        doneText = String(
          (
            fin as {
              text: unknown;
            }
          ).text,
        );
      }
      if (traceOn) {
        yield await commit(
          'running',
          'graph.trace',
          'recorded',
          graphTraceCompletedPayload({
            node,
            nodeId: cur,
            durationMs: Date.now() - traceStartedAt,
            output,
            model: traceModel,
          }),
        );
      }
      const e = await commit(
        'completed',
        'run.completed',
        'recorded',
        doneText ? { text: doneText } : undefined,
      );
      yield e;
      break;
    } else if (node.type === 'llm:generate') {
      lastLlmNodeId = cur;
      const ln = node as {
        type: 'llm:generate';
        prompt: string;
        messages?: string;
        tools?: string[];
        model?: string | AgentModelRef;
        output?: unknown;
      };
      const nodeModelRef = resolveAgentModelRef(ln.model, agent);
      const runScopedSteer: (() => Promise<SteerMessage[]>) | undefined = opts.steerFor
        ? () => opts.steerFor?.(runId) ?? Promise.resolve([])
        : undefined;
      yield* applySteerMessages({
        steer: opts.steerMessages ?? runScopedSteer,
        ack: opts.ackSteerMessages,
        st,
        commit,
      });
      if (ln.messages) {
        lastMsg = ln.messages;
      }
      let binding: ModelBinding | null = null;
      let fallbackBindings: ModelBinding[] = [];
      if (isPort(opts.models)) {
        const coords = resolveModelForPort(
          ln.model as
            | string
            | {
                provider: string;
                model: string;
              }
            | undefined,
          agent,
        );
        if (coords) {
          try {
            binding = await (opts.models as ModelsPort).get(coords.provider, coords.model);
          } catch {
            binding = null;
          }
        }
      } else {
        binding =
          findBind(opts.models as ProviderConfig[], ln.model as never, agent)?.binding ?? null;
      }
      fallbackBindings = await resolveFallbackBindings(agent, opts.models);
      if (!binding) {
        const e = await commit('failed', 'run.failed');
        yield e;
        throw Object.assign(new Error('model_unresolved'), { code: 'model_unresolved' });
      }
      const resolvedBinding = binding;
      if (
        effectiveModelWindow(binding) === undefined &&
        positiveWindow(nodeModelRef?.generation?.contextWindowTokens) === undefined
      ) {
        const e = await commit('failed', 'run.failed');
        yield e;
        throw Object.assign(
          new Error(
            `model ${binding.model.name} has no context window set; set it in project settings or on the node model generation`,
          ),
          { code: 'model_context_window_missing' },
        );
      }
      async function* drainCompaction(
        gen: AsyncGenerator<CompactionPassEvent>,
      ): AsyncGenerator<Event> {
        let startedId: string | undefined;
        for await (const ev of gen) {
          if (ev.type === 'started') {
            startedId = ev.id;
            yield await commit('running', 'compaction.started', 'recorded', {
              id: ev.id,
              reason: ev.reason === 'manual' ? 'manual' : 'threshold',
              coveredFrom: ev.coveredFrom,
              coveredUntil: ev.coveredUntil,
            });
          } else if (ev.type === 'completed') {
            const m = ev.message;
            compactionNote = undefined;
            const u = m.stats.usage as Record<string, unknown> | undefined;
            tokens +=
              typeof u?.totalTokens === 'number' && Number.isFinite(u.totalTokens)
                ? u.totalTokens
                : (typeof u?.inputTokens === 'number' ? u.inputTokens : 0) +
                  (typeof u?.outputTokens === 'number' ? u.outputTokens : 0);
            const completed = await commit('running', 'compaction.completed', 'recorded', {
              id: m.id,
              coveredFrom: m.coveredFrom,
              coveredUntil: m.coveredUntil,
              ...(typeof m.messageCount === 'number' ? { messageCount: m.messageCount } : {}),
              reason: m.reason,
              tokensBefore: m.stats.tokensBefore,
              tokensAfter: m.stats.tokensAfter,
              summary: m.content,
              ...(typeof m.coveredUntilEngSeq === 'number'
                ? { coveredUntilEngSeq: m.coveredUntilEngSeq }
                : {}),
              ...(m.coveredKind !== undefined ? { coveredKind: m.coveredKind } : {}),
              ...(m.coveredToolCallId !== undefined
                ? { coveredToolCallId: m.coveredToolCallId }
                : {}),
              ...(m.coveredUntilRunId !== undefined
                ? { coveredUntilRunId: m.coveredUntilRunId }
                : {}),
              ...(typeof m.coveredUntilSeq === 'number'
                ? { coveredUntilSeq: m.coveredUntilSeq }
                : {}),
              ...(m.durable !== undefined ? { durable: m.durable } : {}),
              ...(m.unresolvedReason !== undefined ? { unresolvedReason: m.unresolvedReason } : {}),
              ...(m.model ? { model: m.model } : {}),
            });
            yield completed;
            stampCompactionAnchor(st.messages, sourceOfEvent(completed));
            if (m.stats.usage && typeof m.stats.usage === 'object') {
              yield await commit('running', 'model.usage', 'recorded', {
                model: ev.usageModel.name,
                ...(ev.usageModel.id === undefined ? {} : { modelId: ev.usageModel.id }),
                agentId: agent.id,
                kind: 'chat',
                purpose: 'run.compact',
                usage: m.stats.usage,
              });
            }
          } else if (ev.type === 'failed') {
            compactionNote = compactionFailNote(ev.error);
            const id = ev.id ?? startedId;
            yield await commit('running', 'compaction.failed', 'recorded', {
              ...(id ? { id } : {}),
              error: ev.error,
            });
            if (ev.usage !== undefined && ev.usage !== null && typeof ev.usage === 'object') {
              const usageModel = ev.usageModel ?? {
                name: resolvedBinding.model.name,
                ...(resolvedBinding.model.id === undefined ? {} : { id: resolvedBinding.model.id }),
              };
              yield await commit('running', 'model.usage', 'recorded', {
                model: usageModel.name,
                ...(usageModel.id === undefined ? {} : { modelId: usageModel.id }),
                agentId: agent.id,
                kind: 'chat',
                purpose: 'run.compact',
                usage: ev.usage,
              });
            }
          } else if (ev.type === 'skipped') {
            compactionNote = compactionSkipNote(ev.reason);
          } else if (ev.type === 'pressure') {
            if (!pressureNoted) {
              compactionNote = contextPressureNote();
              pressureNoted = true;
            }
          } else if (PASSTHROUGH_MODEL_EVENTS.has(ev.type)) {
            yield {
              ...mkEv(ctx(), ev.type),
              metadata: ev.data as Record<string, unknown>,
              agentId: agent.id,
            };
          }
        }
      }
      const manualRequest = await opts.compactionRequest?.();
      if (manualRequest) {
        let outcome: CompactionOutcome = { compacted: false };
        try {
          const pass = teeCompactionOutcome(
            compactForced(compactionCtx(binding, nodeModelRef?.generation)),
            (captured) => {
              outcome = captured;
            },
          );
          for await (const ev of drainCompaction(pass)) {
            yield ev;
          }
        } catch (err) {
          const code = (err as { code?: unknown }).code;
          outcome = {
            compacted: false,
            error: err instanceof Error ? err.message : String(err),
            ...(typeof code === 'string' ? { code } : {}),
          };
        } finally {
          // Settles on every exit, including a discarded generator (stop or
          // lease loss unwinds without reaching the code after the try): a
          // consumed request left unsettled would hang in the table forever.
          if (opts.signal?.aborted && !outcome.compacted) {
            outcome = { compacted: false, reason: 'cancelled' };
          }
          await opts.settleCompactionRequest?.(manualRequest.requestId, outcome);
        }
      } else if (!opts.compactOnly) {
        for await (const ev of drainCompaction(
          runSummaryPassIfDue(compactionCtx(binding, nodeModelRef?.generation)),
        )) {
          yield ev;
        }
      }
      if (opts.compactOnly) {
        const e = await commit('completed', 'run.completed', 'recorded');
        yield e;
        break;
      }
      const bindingsToTry = [binding, ...fallbackBindings];
      let lastError: unknown;
      let res: LlmResult | undefined;
      let usedModel = '';
      let usedModelId = '';
      let startedAt = 0;
      let overflowRecovered = false;
      const repairRaw =
        nodeModelRef?.generation?.structuredOutputRepairAttempts ??
        agent.generation?.structuredOutputRepairAttempts;
      const repairLimit =
        typeof repairRaw === 'number' && Number.isFinite(repairRaw) && repairRaw >= 0
          ? Math.min(MAX_STRUCTURED_OUTPUT_REPAIR_ATTEMPTS, Math.floor(repairRaw))
          : DEFAULT_STRUCTURED_OUTPUT_REPAIR_ATTEMPTS;
      const stallWindowMs =
        stallWindowMsOf(opts.stallWatchdog?.windowMs) ??
        stallWindowMsOf(nodeModelRef?.generation?.stallTimeoutMs) ??
        stallWindowMsOf(agent.generation?.stallTimeoutMs) ??
        DEFAULT_STALL_WINDOW_MS;
      const stallMaxRestarts = stallMaxRestartsOf(
        opts.stallWatchdog?.maxRestarts ??
          nodeModelRef?.generation?.stallMaxRestarts ??
          agent.generation?.stallMaxRestarts,
      );
      const stallBudget = new StallRestartBudget(stallMaxRestarts);
      let repairAttempts = 0;
      let repairMessages: unknown[] | undefined;
      let budgetStoppedDuringLlm = false;
      bindingsLoop: for (let attempt = 0; attempt < bindingsToTry.length; attempt++) {
        const currentBinding = bindingsToTry[attempt];
        if (!currentBinding) {
          continue;
        }
        for (;;) {
          res = undefined;
          let stallReason: StallReason | undefined;
          try {
            await commit('running', 'model.requested', 'recorded', {
              ...(repairAttempts > 0 ? { repairAttempt: repairAttempts } : {}),
            });
            usedModel = currentBinding.model.name;
            usedModelId = currentBinding.model.id ?? '';
            startedAt = Date.now();
            const notes: LlmNote[] = [];
            if (hooks) {
              for (const eff of hooks.bus.drainDeferred()) {
                if (eff.kind === 'context') {
                  hookNotes.push({ tag: 'hooks', text: eff.text });
                }
              }
            }
            yield* syncRunContextEvents();
            const wrap = wrapDue();
            const left = budgetLeftForPrompt();
            if (wrap) {
              notes.push(budgetNote(left ?? {}, true, budgetSource(), budgetPolicyOf()));
            } else if (left?.warn !== undefined) {
              notes.push(budgetNote(left, false, budgetSource(), budgetPolicyOf()));
            }
            if (compactionNote) {
              notes.push(compactionNote);
            }
            if (loopGuard.streak >= NUDGE_AFTER_IDENTICAL_CALLS) {
              notes.push(loopNote(loopGuard.tool, loopGuard.streak));
            }
            if (loopGuard.failureStreak >= NUDGE_AFTER_SAME_FAILURES) {
              notes.push(
                sameFailureNote(
                  loopGuard.failureTool,
                  loopGuard.failureStreak,
                  loopGuard.failureError,
                ),
              );
            }
            const notesErrors: string[] = contextNoteErrors.splice(0, contextNoteErrors.length);
            if (opts.notes?.length || capabilityNotes.length > 0 || caps.enabled.length > 0) {
              const noteCtx = noteContextOf(cur);
              for (const provider of [...(opts.notes ?? []), ...capabilityNotes]) {
                if (provider.contextKind !== undefined) {
                  continue;
                }
                try {
                  notes.push(
                    ...(await screenMemoryFactNotes(opts.contentGuard, await provider(noteCtx))),
                  );
                } catch (e) {
                  notesErrors.push(`${cur}: ${e instanceof Error ? e.message : String(e)}`);
                }
              }
              for (const c of caps.enabled) {
                for (const provider of c.notes) {
                  if (provider.contextKind !== undefined) {
                    continue;
                  }
                  try {
                    notes.push(
                      ...(await screenMemoryFactNotes(opts.contentGuard, await provider(noteCtx))),
                    );
                  } catch (e) {
                    notesErrors.push(`${cur}: ${e instanceof Error ? e.message : String(e)}`);
                  }
                }
              }
            }
            const attemptAbort = new AbortController();
            const onParentAbort = (): void => attemptAbort.abort(opts.signal?.reason);
            if (opts.signal?.aborted) {
              attemptAbort.abort(opts.signal.reason);
            } else {
              opts.signal?.addEventListener('abort', onParentAbort, { once: true });
            }
            const watchdog = new ModelPhaseWatchdog({
              windowMs: stallWindowMs,
              onStall: (reason) => {
                stallReason = reason;
                attemptAbort.abort(codedRunError('model_stalled', `model ${reason}`));
              },
            });
            const stream = runLlmGenerate(
              {
                type: 'llm:generate',
                prompt: ln.prompt,
                messages: ln.messages,
                tools: wrap ? [] : ln.tools,
                model: ln.model as never,
                output: ln.output,
              },
              {
                agent: agent,
                state: st,
                input,
                output,
                modelBinding: currentBinding,
                toolRegistry: toolRegistry,
                signal: attemptAbort.signal,
                notes,
                notesErrors,
                packOutputs: caps.enabled,
                skills,
                ...(universe?.skillsPolicy !== undefined
                  ? { skillsPolicy: universe.skillsPolicy }
                  : {}),
                skillsEnabled: universe?.skillsEnabled !== false,
                paths: opts.paths,
                permissions: opts.permissions,
                hooks,
                steps,
                sessionId: opts.state.sessionId,
                runId,
                channelNote: opts.channelNote,
                contextNote: opts.contextNote,
                contextEntries: opts.contextEntries,
                runtime: opts.runtime,
                fileAccess: opts.fileAccess,
                excludedMediaPaths,
                modelGate: opts.modelGate,
                ...(repairMessages === undefined ? {} : { repairMessages }),
                onModelActivity: (event) => {
                  if (event.phase === 'start') {
                    watchdog.start();
                  } else if (event.phase === 'chunk') {
                    watchdog.activity(event.hasOutput === true);
                  } else {
                    watchdog.stop();
                  }
                },
              },
            );
            try {
              for await (const event of stream) {
                if (PASSTHROUGH_MODEL_EVENTS.has(event.type)) {
                  yield {
                    ...mkEv(ctx(), event.type),
                    metadata: event.data as Record<string, unknown>,
                    agentId: agent.id,
                  };
                } else if (event.type === 'model.chunk') {
                  await commit(
                    'running',
                    'model.chunk',
                    'recorded',
                    event.data as Record<string, unknown>,
                  );
                } else if (event.type === 'model.completed') {
                  res = event.data as LlmResult;
                }
              }
            } finally {
              watchdog.stop();
              opts.signal?.removeEventListener('abort', onParentAbort);
            }
            if (opts.signal?.aborted) {
              throw codedRunError('cancelled', 'run cancelled');
            }
            if (!res) {
              stallReason = 'abandoned';
              throw codedRunError(
                'model_abandoned',
                'model stream ended without a completed result',
              );
            }
            if (ln.output !== undefined && res.structuredError !== undefined) {
              tokens += usageTokensOf(res.usage);
              if (repairAttempts >= repairLimit) {
                throw codedRunError(
                  'structured_output_invalid',
                  `structured output invalid after ${repairAttempts} repair attempt(s): ${res.structuredError}`,
                );
              }
              repairAttempts += 1;
              const rawText =
                typeof res.structuredRaw === 'string'
                  ? res.structuredRaw
                  : (res.text ??
                    (res.structuredRaw === undefined ? '' : JSON.stringify(res.structuredRaw)));
              repairMessages = [
                {
                  role: 'user',
                  content: repairPromptFor({
                    schema: ln.output,
                    rawText,
                    issues: res.structuredIssues ?? [],
                  }),
                },
              ];
              yield await commit('running', 'model.retry', 'recorded', {
                attempt: repairAttempts,
                maxRetries: repairLimit,
                delayMs: 0,
                message: `structured output invalid (${repairAttempts}/${repairLimit}): ${res.structuredError}`,
                code: 'structured_output_invalid',
                ...(res.structuredIssues === undefined ? {} : { issues: res.structuredIssues }),
              });
              steps += 1;
              const overRepair = overBudget();
              if (overRepair && !suppressBudgetStop()) {
                const outcome = await budgetStop(overRepair);
                yield outcome.event;
                if (outcome.stop) {
                  budgetStoppedDuringLlm = true;
                  break bindingsLoop;
                }
              }
              continue;
            }
            lastError = undefined;
            break bindingsLoop;
          } catch (err) {
            if (stallReason !== undefined && !opts.signal?.aborted) {
              const next = stallBudget.next();
              if (next === null) {
                lastError = new ModelStalledError(stallReason, stallBudget.restarts, stallWindowMs);
                break;
              }
              yield await commit('running', 'model.retry', 'recorded', {
                attempt: next + 1,
                maxRetries: stallMaxRestarts,
                delayMs: 0,
                message: `model ${stallReason}; restart ${next + 1}/${stallMaxRestarts}`,
                code: 'model_stalled',
                stallReason,
                restart: next + 1,
              });
              continue;
            }
            lastError = err;
            if (!overflowRecovered && overflowCompactionEnabled && isContextOverflowError(err)) {
              overflowRecovered = true;
              let compacted = false;
              for await (const ev of drainCompaction(
                runForcedCompaction(compactionCtx(currentBinding, nodeModelRef?.generation)),
              )) {
                if (ev.type === 'compaction.completed') {
                  compacted = true;
                }
                yield ev;
              }
              if (compacted) {
                lastError = undefined;
                usedModel = '';
                usedModelId = '';
                attempt = -1;
                continue bindingsLoop;
              }
            }
            break;
          }
        }
      }
      if (budgetStoppedDuringLlm) {
        break;
      }
      if (lastError) {
        throw lastError;
      }
      if (!res) {
        throw Object.assign(new Error('model completed without result'), {
          code: 'model_completed_without_result',
        });
      }
      output = res;
      let assistantMsg: Record<string, unknown> | undefined;
      if (lastMsg) {
        const key = stateKeyOf(lastMsg);
        if (key) {
          let arr = st[key] as unknown[] | undefined;
          if (!Array.isArray(arr)) {
            const inp = input as {
              messages?: unknown;
            };
            arr = Array.isArray(inp?.messages) ? [...(inp.messages as unknown[])] : [];
            st[key] = arr;
          }
          assistantMsg = {
            role: 'assistant',
            content: res.text ?? '',
            ...(res.reasoning ? { reasoning: res.reasoning } : {}),
            toolCalls: res.toolCalls,
            finishReason: res.finishReason,
            sources: res.sources,
            files: res.files,
            usage: res.usage,
          };
          arr.push(assistantMsg);
        }
      }
      tokens += usageTokensOf(res.usage);
      if (closingPhase === 'pending' || (closingPhase === 'none' && closingArmed)) {
        closingPhase = 'done';
        closingReport = res.text ?? '';
      }
      const completedMeta: Record<string, unknown> = {};
      if (usedModel) {
        completedMeta.model = usedModel;
      }
      if (usedModelId) {
        completedMeta.modelId = usedModelId;
      }
      completedMeta.agentId = agent.id;
      if (startedAt > 0) {
        completedMeta.durationMs = Date.now() - startedAt;
      }
      if (res.text) {
        completedMeta.text = res.text;
      }
      if (res.reasoning) {
        completedMeta.reasoning = res.reasoning;
      }
      if (res.usage) {
        completedMeta.usage = res.usage;
      }
      if (res.toolCalls) {
        completedMeta.toolCalls = res.toolCalls;
      }
      if (res.sources) {
        completedMeta.sources = res.sources;
      }
      if (res.files) {
        completedMeta.files = res.files;
      }
      completedMeta.finishReason = res.finishReason;
      const e = await commit('running', 'model.completed', 'recorded', completedMeta);
      yield e;
      if (assistantMsg) {
        stampFromEvent(assistantMsg, e, 'assistant');
      }
      if (res.finishReason === 'tool-calls') {
        await commit('running', 'tool.requested');
      }
      if (res.finishReason === 'length' && lengthCutLimit > 0 && closingPhase === 'none') {
        lengthCuts += 1;
        if (lengthCuts > lengthCutLimit) {
          closingReason = 'length';
          closingPhase = 'pending';
          closingSuppressions = 0;
          yield await commit('running', 'model.closing', 'recorded', { reason: 'length_cuts' });
        } else {
          pushContinuationMessage(st, lastMsg);
          yield await commit('running', 'model.continued', 'recorded', {
            finishReason: 'length',
            cuts: lengthCuts,
          });
        }
        nodeSteps.set(cur, (nodeSteps.get(cur) ?? 0) + 1);
        steps += 1;
        const overCut = overBudget();
        if (overCut && !suppressBudgetStop()) {
          const outcome = await budgetStop(overCut);
          yield outcome.event;
          if (outcome.stop) {
            break;
          }
        }
        continue;
      }
      if (res.finishReason !== 'length') {
        lengthCuts = 0;
      }
    } else if (node.type === 'tool:call') {
      const tn = node as ToolCallFixed | ToolCallBatch;
      const planNodeTypes = collectPlanNodeTypes(plan.nodes);
      const needsIntent = (() => {
        const names: string[] = 'name' in tn && tn.name ? [tn.name] : [];
        return names.some((n) => {
          const def = toolRegistry.get(n);
          const se = def?.sideEffect;
          return se === 'financial' || se === 'destructive' || se === 'credentialed';
        });
      })();
      if (needsIntent) {
        await commit('running', 'tool.intent', 'intent');
      }
      let res: {
        results: ToolCallResult[];
      };
      const outputBeforeBarrier = new Proxy((output as Record<string, unknown>) ?? {}, {
        get(target, prop, receiver) {
          if (prop === 'results') {
            throw Object.assign(new Error('$output.results not available before barrier'), {
              code: 'output_not_ready',
            });
          }
          return Reflect.get(target, prop, receiver);
        },
      });
      try {
        res = await executeToolCall(tn, {
          state: st,
          output: outputBeforeBarrier,
          input,
          resume: st.$resume ?? null,
          toolRegistry: toolRegistry,
          permissions: opts.permissions,
          ...(agent.guards === undefined ? {} : { toolGuards: agent.guards }),
          paths: opts.paths,
          ...(capabilitySet !== undefined ? { boundaries: capabilitySet.boundaries } : {}),
          ...(opts.liveCapabilities !== undefined ? { liveCapabilities: true } : {}),
          pollGuard,
          signal: opts.signal ?? new AbortController().signal,
          runId,
          nodeId: cur,
          nodeExecutionId: `${runId}:${cur}:${steps}`,
          sessionId: opts.state.sessionId,
          toolMessages: opts.toolMessages,
          messagesPath: lastMsg,
          resumePayload: entryResumeActive ? opts.resumePayload : undefined,
          resumeInterruptId: entryResumeActive ? opts.resumeInterruptId : undefined,
          resumeNote: entryResumeActive ? opts.resumeNote : undefined,
          resumeRejected: entryResumeActive ? opts.rejected === true : undefined,
          headless: opts.headless,
          osSandbox: opts.osSandbox,
          planNodeTypes,
          toolOutput: agent.toolOutput,
          ...(opts.contentGuard === undefined ? {} : { guard: opts.contentGuard }),
          hooks,
          env: opts.env,
          agentId: agent.id,
          process: opts.process,
          fileAccess: opts.fileAccess,
          permissionGrants: opts.permissionGrants,
          ...(opts.autoMode === undefined ? {} : { autoMode: opts.autoMode }),
          runControl: opts.runControl,
          ...(opts.awaitGuard === undefined ? {} : { awaitGuard: opts.awaitGuard }),
        });
      } catch (e) {
        if (e instanceof WaitInterrupt) {
          const interruptId = e.interruptId ?? crypto.randomUUID();
          delete st.$resume;
          const resumeSchema: Record<string, unknown> = {
            type: 'object',
            properties: {
              timedOut: { type: 'boolean' },
              cause: { type: 'string' },
            },
          };
          const snap = mkSnap(ctx(), 'waiting');
          snap.cursor.interrupt = {
            interruptId,
            reason: 'wait',
            resumeSchema,
            nodeId: cur,
            source: 'tool_wait',
            waitMode: e.wakeKey === undefined ? 'sleep' : 'await',
            ...(e.onTimeout !== undefined ? { onTimeout: e.onTimeout } : {}),
            ...(e.wakeKey !== undefined ? { wakeKey: e.wakeKey } : {}),
            output,
          };
          snap.cursor.timers = [{ id: interruptId, fireAt: e.fireAt }];
          seq += 1;
          const ev: Event = { ...mkEv(ctx(), 'wait.started'), agentId: agent.id };
          ev.metadata = {
            interruptId,
            reason: 'wait',
            resumeSchema,
            mode: e.wakeKey === undefined ? 'sleep' : 'await',
            fireAt: e.fireAt,
            ...(e.onTimeout !== undefined ? { onTimeout: e.onTimeout } : {}),
            ...(e.wakeKey !== undefined ? { wakeKey: e.wakeKey } : {}),
            source: e.wakeKey === undefined ? 'timer' : 'wait',
          };
          await opts.state.commit(snap, [ev], { kind: 'recorded', sequence: seq });
          yield ev;
          break;
        }
        if (e instanceof AskUserInterrupt) {
          const interruptId = e.interruptId ?? crypto.randomUUID();
          delete st.$resume;
          const snap = mkSnap(ctx(), 'needs_input');
          snap.cursor.interrupt = {
            interruptId,
            reason: e.prompt,
            resumeSchema: e.resumeSchema ?? {
              type: 'object',
              properties: {
                text: { type: 'string' },
                optionIds: { type: 'array', items: { type: 'string' } },
              },
            },
            nodeId: cur,
            source: e.source ?? 'ask_user',
            tool: e.tool,
            output,
          };
          seq += 1;
          const ev: Event = { ...mkEv(ctx(), EVENT_TYPES.INTERRUPT_TRIGGERED), agentId: agent.id };
          ev.metadata = {
            interruptId,
            reason: e.prompt,
            resumeSchema: e.resumeSchema,
            source: e.source ?? 'ask_user',
            tool: e.tool,
          };
          await opts.state.commit(snap, [ev], { kind: 'recorded', sequence: seq });
          yield ev;
          break;
        }
        throw e;
      }
      applyAgentControlToolResults(res.results, st);
      output = { results: res.results };
      let batchSucceeded = false;
      for (const r of res.results) {
        const toolDef = toolRegistry.get(r.name);
        const outputStr = serializeToolResult(r.result);
        if (!r.skipped && !r.cancelled) {
          recordToolCall(loopGuard, r.name, toolCallSignature(r.name, r.input));
          if (r.isError) {
            recordToolResult(loopGuard, r.name, outputStr);
          } else {
            recordToolResult(loopGuard, r.name);
            batchSucceeded = true;
          }
        }
        const callInput = (() => {
          if ('name' in tn && typeof tn.name === 'string') {
            const fixed = tn as ToolCallFixed;
            if (r.id === `${runId}:${cur}:0`) {
              return fixed.args;
            }
          }
          return undefined;
        })();
        const meta: Record<string, unknown> = {
          toolCallId: r.id,
          name: r.name,
          output: outputStr,
          ...(toolDef?.source === undefined ? {} : { capabilitySource: toolDef.source }),
          ...(liveRevision === undefined ? {} : { capabilityRevision: liveRevision }),
          ...(liveVersions === undefined ? {} : { capabilityVersions: liveVersions }),
        };
        const sideEffect =
          toolDef === undefined
            ? undefined
            : toolSideEffectFor(toolDef, callInput ?? r.input ?? {});
        if (sideEffect !== undefined) {
          meta.sideEffect = sideEffect;
        }
        if (!r.skipped && !r.cancelled && toolDef?.group === 'memory' && sideEffect === 'write') {
          memoryWrites += 1;
        }
        if (r.pollDenied !== undefined) {
          meta.pollDenied = true;
          meta.pollTarget = r.pollDenied.target;
          meta.pollRepeats = r.pollDenied.repeats;
        }
        const presented = presentedToolMessage(st.messages, r.id);
        if (presented !== undefined) {
          meta.message = presented;
        }
        if (callInput !== undefined) {
          meta.input = callInput;
        }
        const e = await commit(
          'running',
          r.isError ? 'tool.failed' : 'tool.completed',
          'recorded',
          meta,
        );
        yield e;
        stampToolSource(st.messages, r.id, toolSourceOf(e));
      }
      if (batchSucceeded) {
        resetToolResultFailures(loopGuard);
      }
      if (res.results.length === 0) {
        const e = await commit('running', 'tool.completed');
        yield e;
      }
    } else if (node.type === 'control:route') {
      const rn = node as {
        type: 'control:route';
        prompt?: string;
        routes: { key: string; label?: string; description?: string }[];
        model?:
          | string
          | {
              provider: string;
              model: string;
            };
        minConfidence?: number;
        onError?: 'fail' | 'default';
      };
      const fallbackOnError = rn.onError === 'default';
      const routeModel = await routeModelTarget(opts.models, rn.model, agent);
      const binding = routeModel.coords
        ? await loadRouteBinding(opts.models, routeModel.coords, agent)
        : null;
      const routeStartedAt = Date.now();
      let decision: RouteDecision | undefined;
      let routeUsage: unknown;
      let failure:
        | {
            error: unknown;
            code: string;
            message: string;
            model?: string;
            modelId?: string;
            modelKind?: ModelKind;
          }
        | undefined;
      if (!binding) {
        failure = {
          error: Object.assign(new Error('model_unresolved'), { code: 'model_unresolved' }),
          code: 'model_unresolved',
          message: routeModel.coords
            ? `route model ${routeModel.coords.provider}/${routeModel.coords.model} is unavailable`
            : 'route model is not configured',
        };
      } else {
        const modelKind = binding.model.kind ?? 'chat';
        traceModel = binding.model.name;
        await commit('running', 'model.requested', 'recorded', {
          model: binding.model.name,
          ...(binding.model.id ? { modelId: binding.model.id } : {}),
          modelKind,
          purpose: 'graph.route',
          modelSource: routeModel.source,
        });
        const routeState = typeof input === 'string' ? input : JSON.stringify(input ?? {});
        const routeSlots = graphSlots(opts, st, input, output);
        const routeRef =
          rn.model === ORG_DECISION_MODEL_REF ? undefined : resolveAgentModelRef(rn.model, agent);
        try {
          if (modelKind === 'decision') {
            const result = await evaluateDecision(
              binding,
              { state: routeState, questions: routeDecisionQuestions(rn, routeSlots) },
              {
                signal: opts.signal,
                gate: opts.modelGate,
                timeoutMs: getExternalTimeouts().decisionMs,
              },
            );
            const usage = result.usage;
            routeUsage = {
              ...(usage.inputTokens !== undefined ? { inputTokens: usage.inputTokens } : {}),
              ...(usage.outputTokens !== undefined ? { outputTokens: usage.outputTokens } : {}),
              totalTokens:
                usage.totalTokens ?? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0),
              ...(usage.cost !== undefined ? { cost: usage.cost } : {}),
            };
            decision = routeDecisionOf(result, rn.routes, rn.minConfidence);
            if (!decision) {
              const below =
                rn.minConfidence !== undefined && routeDecisionOf(result, rn.routes) !== undefined;
              throw routeUnresolvedError({
                nodeId: cur,
                model: binding.model.name,
                kind: modelKind,
                reason: below ? 'below-confidence' : 'no-answer',
                minConfidence: rn.minConfidence,
              });
            }
          } else {
            const routeSignal = composeTimeoutSignal(opts.signal, getExternalTimeouts().decisionMs);
            const stream = callModel({
              binding,
              prompt: routeInstruction(rn, routeSlots),
              messages: [{ role: 'user', content: routeState }],
              toolNames: [],
              signalOrRegistry: routeSignal,
              outputSchema: routeOutputSchema(rn.routes),
              settings: { effort: routeRef?.effort, generation: routeRef?.generation },
              gate: opts.modelGate,
            });
            let text: string | undefined;
            for await (const chunk of stream) {
              if (chunk.type === 'completed') {
                text = chunk.text ?? '';
                routeUsage = chunk.usage;
              }
            }
            decision = parseRouteDecision(text ?? '', rn.routes);
            if (!decision) {
              throw routeUnresolvedError({
                nodeId: cur,
                model: binding.model.name,
                kind: modelKind,
                reason: 'invalid-route',
              });
            }
          }
        } catch (err) {
          failure = {
            error: err,
            code: routeFailureCode(err),
            message: err instanceof Error ? err.message : String(err),
            model: binding.model.name,
            ...(binding.model.id ? { modelId: binding.model.id } : {}),
            modelKind,
          };
        }
        if (decision) {
          if (routeUsage && typeof routeUsage === 'object') {
            const u = routeUsage as Record<string, unknown>;
            const total =
              typeof u.totalTokens === 'number' && Number.isFinite(u.totalTokens)
                ? u.totalTokens
                : (typeof u.inputTokens === 'number' ? u.inputTokens : 0) +
                  (typeof u.outputTokens === 'number' ? u.outputTokens : 0);
            tokens += total;
          }
          const routeOutput: Record<string, unknown> = {
            route: decision.key,
            ...(decision.confidence !== undefined ? { confidence: decision.confidence } : {}),
          };
          output = routeOutput;
          yield await commit('running', 'model.completed', 'recorded', {
            model: binding.model.name,
            ...(binding.model.id ? { modelId: binding.model.id } : {}),
            agentId: agent.id,
            modelKind,
            kind: modelKind,
            purpose: 'graph.route',
            modelSource: routeModel.source,
            route: routeOutput.route,
            ...(decision.confidence !== undefined
              ? {
                  confidence: decision.confidence,
                  confidenceSource: modelKind === 'decision' ? 'calibrated' : 'self-reported',
                }
              : {}),
            durationMs: Date.now() - routeStartedAt,
            ...(routeUsage !== undefined ? { usage: routeUsage } : {}),
          });
        }
      }
      if (failure) {
        if (routeUsage !== undefined && routeUsage !== null && typeof routeUsage === 'object') {
          const modelName = binding?.model.name ?? failure.model ?? '';
          const modelId = binding?.model.id ?? failure.modelId;
          yield await commit('running', 'model.usage', 'recorded', {
            model: modelName,
            ...(modelId ? { modelId } : {}),
            agentId: agent.id,
            kind: failure.modelKind ?? binding?.model.kind ?? 'chat',
            purpose: 'graph.route',
            usage: routeUsage,
          });
        }
        const aborted = opts.signal?.aborted === true || failure.code === 'cancelled';
        if (!fallbackOnError || aborted) {
          const e = await commit('failed', 'run.failed');
          yield e;
          throw failure.error;
        }
        output = {
          route: null,
          fallback: true,
          error: { code: failure.code, message: failure.message },
        };
        yield await commit('running', 'model.failed', 'recorded', {
          purpose: 'graph.route',
          modelSource: routeModel.source,
          ...(failure.model ? { model: failure.model } : {}),
          ...(failure.modelId ? { modelId: failure.modelId } : {}),
          ...(failure.modelKind ? { modelKind: failure.modelKind } : {}),
          route: null,
          fallback: true,
          code: failure.code,
          message: failure.message,
          durationMs: Date.now() - routeStartedAt,
        });
      }
    } else if (node.type === 'control:assign') {
      const asn = node as {
        type: 'control:assign';
        patch: Record<string, unknown>;
      };
      const patched: string[] = [];
      for (const [k, v] of Object.entries(asn.patch)) {
        let ev: unknown = v;
        if (typeof v === 'string' && v.trim().startsWith('$')) {
          try {
            ev = evalExpr(v, slots);
          } catch {
            ev = v;
          }
        } else if (typeof v === 'string' && v.includes('{$')) {
          ev = v.replace(/\{\$[^}]+\}/g, (m) => {
            try {
              return String(evalExpr(m.slice(1, -1), slots));
            } catch {
              return m;
            }
          });
        }
        st[k] = applyReducer(k, st[k], ev, {
          reducers: agent.state?.reducers,
          mergeState: opts.mergeState,
        });
        patched.push(k);
      }
      output = { patched };
      const e = await commit('running', 'node.completed');
      yield e;
    } else if (node.type === 'control:goto') {
      const g = node as {
        type: 'control:goto';
        target: string;
      };
      let tgt: unknown;
      try {
        tgt = evalExpr(g.target, slots);
      } catch (e) {
        const ev = await commit('failed', 'run.failed');
        yield ev;
        throw Object.assign(new Error((e as Error).message), { code: 'goto_target_missing' });
      }
      if (typeof tgt !== 'string' || !plan.nodes[tgt]) {
        const ev = await commit('failed', 'run.failed');
        yield ev;
        throw Object.assign(new Error('goto_target_missing'), { code: 'goto_target_missing' });
      }
      if (traceOn) {
        yield await commit(
          'running',
          'graph.trace',
          'recorded',
          graphTraceCompletedPayload({
            node,
            nodeId: cur,
            durationMs: Date.now() - traceStartedAt,
            output,
            model: traceModel,
          }),
        );
        yield await commit('running', 'graph.trace', 'recorded', {
          phase: 'edge',
          fromNodeId: cur,
          toNodeId: tgt,
          jump: true,
        });
      }
      cur = tgt;
      nodeSteps.set(cur, (nodeSteps.get(cur) ?? 0) + 1);
      steps += 1;
      const over = overBudget();
      if (over && !suppressBudgetStop()) {
        const outcome = await budgetStop(over);
        yield outcome.event;
        if (outcome.stop) {
          break;
        }
      }
      continue;
    } else if (node.type === 'control:interrupt') {
      const ir = node as {
        type: 'control:interrupt';
        reason: string;
        resumeSchema: JsonSchema;
      };
      if (opts.headless) {
        const message = sandboxDenyText('interrupt', 'user input');
        const e = await commit('failed', 'run.failed', 'recorded', {
          code: 'headless_blocked',
          message,
        });
        yield e;
        throw Object.assign(new Error(message), { code: 'headless_blocked' });
      }
      const interruptId = crypto.randomUUID();
      delete st.$resume;
      const snap = mkSnap(ctx(), 'needs_input');
      snap.cursor.interrupt = {
        interruptId,
        reason: ir.reason,
        resumeSchema: ir.resumeSchema,
        nodeId: cur,
        source: 'interrupt',
        output,
      };
      seq += 1;
      const ev: Event = { ...mkEv(ctx(), EVENT_TYPES.INTERRUPT_TRIGGERED), agentId: agent.id };
      ev.metadata = {
        interruptId,
        reason: ir.reason,
        resumeSchema: ir.resumeSchema,
      };
      await opts.state.commit(snap, [ev], { kind: 'recorded', sequence: seq });
      yield ev;
      if (traceOn) {
        yield await commit(
          'running',
          'graph.trace',
          'recorded',
          graphTraceCompletedPayload({
            node,
            nodeId: cur,
            durationMs: Date.now() - traceStartedAt,
            output,
            model: traceModel,
            status: 'waiting',
          }),
        );
      }
      break;
    } else if (node.type === 'control:spawn') {
      const attempted = Array.isArray(st[STATE_SPAWN_STARTED_KEY])
        ? [...(st[STATE_SPAWN_STARTED_KEY] as string[])]
        : [];
      let prepared: PreparedSpawn;
      let spawnOutcome: Awaited<ReturnType<typeof executeSpawn>>;
      try {
        // Spawn target selection is live: a delegate created earlier in this run or batch is visible here; the run's capability universe stays snapshotted.
        const spawnAgents =
          opts.headless === true || opts.agents.refresh === undefined
            ? opts.agents
            : await opts.agents.refresh();
        const spawnOpts = {
          ...opts,
          agent,
          plan,
          input,
          toolRegistry,
          capabilitySet,
          universe,
          skills,
          agents: spawnAgents,
        };
        prepared = prepareSpawn(node as SpawnNodeSpec, spawnOpts, slots, attempted);
        for (const d of prepared.denied) {
          const e = await commit('running', 'agent.failed', 'recorded', {
            agentId: d.agentId,
            spawnId: d.spawnId,
            code: d.error.code,
            message: d.error.message,
          });
          yield e;
        }
        const started = attempted;
        st[STATE_SPAWN_STARTED_KEY] = started;
        for (const t of prepared.targets) {
          if (started.includes(t.spawnId)) {
            continue;
          }
          started.push(t.spawnId);
          const e = await commit('running', 'agent.spawned', 'recorded', {
            agentId: t.call.agentId,
            agentName: t.def.name,
            spawnId: t.spawnId,
            taskInput: t.call.input,
            ...(t.quota?.maxSteps === undefined ? {} : { quotaSteps: t.quota.maxSteps }),
            ...(t.quota?.maxTokens === undefined ? {} : { quotaTokens: t.quota.maxTokens }),
            ...(t.call.workspace === undefined ? {} : { workspace: t.call.workspace }),
          });
          yield e;
        }
        spawnOutcome = await executeSpawn(
          prepared,
          { ...spawnOpts, hooks },
          opts.childRunner ?? startGraph,
        );
        delete st.$resume;
      } catch (err) {
        const code =
          err &&
          typeof err === 'object' &&
          typeof (
            err as {
              code?: unknown;
            }
          ).code === 'string'
            ? (
                err as {
                  code: string;
                }
              ).code
            : 'spawn_failed';
        const message = err instanceof Error && err.message ? err.message : 'spawn failed';
        const e = await commit('failed', 'run.failed', 'recorded', { code, message });
        yield e;
        throw Object.assign(new Error(message), { code });
      }
      output = prepared.denied;
      if (prepared.denied.length > 0) {
        await appendSpawnResultsMessage(st, lastMsg, prepared.denied, {
          headChars: agent.generation?.context?.spawnResultHeadChars,
          tailChars: agent.generation?.context?.spawnResultTailChars,
          sessionId: opts.state.sessionId,
          paths: opts.paths,
          redactSecrets: agent.toolOutput?.redactSecrets === true,
        });
      }
      if (spawnOutcome.background.length > 0) {
        const spawned = spawnOutcome.background.map((h) => ({
          spawnId: h.spawnId,
          agentId: h.agentId,
          ...(h.agentName !== undefined ? { agentName: h.agentName } : {}),
          status: h.status,
        }));
        appendAssistantNote(
          st,
          lastMsg,
          `Background spawns started (they keep running independently; each settle report enters this thread as a steering message and wakes a new run — do not call wait or poll for them, do not poll agents_run action "status"):\n${JSON.stringify(spawned)}`,
        );
      }
      clearQueuedSpawns(st);
      delete st[STATE_SPAWN_STARTED_KEY];
      const e = await commit('running', 'node.completed');
      yield e;
    } else if (node.type === 'control:handoff') {
      let prepared: ReturnType<typeof prepareHandoff>;
      try {
        // Handoff target selection is live: an agent created earlier in this run is visible here; the run's capability universe stays snapshotted.
        const handoffAgents =
          opts.headless === true || opts.agents.refresh === undefined
            ? opts.agents
            : await opts.agents.refresh();
        prepared = prepareHandoff(
          node as HandoffNodeSpec,
          { ...opts, agent, plan, input, toolRegistry, agents: handoffAgents, universe, skills },
          slots,
          budgetState(),
        );
      } catch (err) {
        const code =
          err &&
          typeof err === 'object' &&
          typeof (
            err as {
              code?: unknown;
            }
          ).code === 'string'
            ? (
                err as {
                  code: string;
                }
              ).code
            : 'handoff_target';
        const message = err instanceof Error && err.message ? err.message : 'handoff failed';
        clearQueuedHandoff(st);
        const e = await commit('failed', 'run.failed', 'recorded', { code, message });
        yield e;
        throw Object.assign(new Error(message), { code });
      }
      yield await commit('running', prepared.emission.type, 'recorded', prepared.emission.metadata);
      agent = prepared.agent;
      plan = prepared.plan;
      input = prepared.input;
      extend = prepared.extend;
      deadlineAt = prepared.deadlineAt;
      st[STATE_HANDOFF_HOPS_KEY] = prepared.nextHops;
      toolRegistry = prepared.toolRegistry;
      capabilitySet = prepared.capabilitySet;
      universe = prepared.universe;
      capabilityNotes = prepared.capabilityNotes;
      inputRecorded = false;
      caps = selectPackOutputs(agent, prepared.packOutputs);
      printPackDiagnostics(caps.diagnostics, opts.logger);
      agentJson = JSON.stringify(agent);
      orderJson = JSON.stringify(plan.order);
      output = { agentId: prepared.agent.id };
      clearQueuedHandoff(st);
      appendAssistantNote(
        st,
        lastMsg,
        'Thread handed off to you. You own the conversation from here.',
      );
      yield await commit('running', 'node.completed');
      if (traceOn) {
        yield await commit(
          'running',
          'graph.trace',
          'recorded',
          graphTraceCompletedPayload({
            node,
            nodeId: cur,
            durationMs: Date.now() - traceStartedAt,
            output,
            model: traceModel,
          }),
        );
        yield await commit('running', 'graph.trace', 'recorded', {
          phase: 'edge',
          fromNodeId: cur,
          toNodeId: prepared.startNodeId,
          jump: true,
        });
      }
      cur = prepared.startNodeId;
      nodeSteps.set(cur, (nodeSteps.get(cur) ?? 0) + 1);
      steps += 1;
      const overHandoff = overBudget();
      if (overHandoff && !suppressBudgetStop()) {
        const outcome = await budgetStop(overHandoff);
        yield outcome.event;
        if (outcome.stop) {
          break;
        }
      }
      continue;
    } else if (node.type === 'control:map') {
      try {
        const maxTokensLimit = effectiveTokens(budgetState());
        const remainingTokens =
          maxTokensLimit === undefined ? undefined : Math.max(1, maxTokensLimit - tokens);
        const prepared = prepareMap(
          node as MapNodeSpec,
          { ...opts, agent, plan, input, toolRegistry, universe, skills },
          slots,
          cur,
          remainingTokens,
        );
        yield await commit('running', 'map.started', 'recorded', {
          nodeId: cur,
          count: prepared.items.length,
          concurrency: prepared.concurrency,
        });
        const mapIter = executeMap(
          prepared,
          { ...opts, agent, plan, input, toolRegistry, capabilitySet, universe, skills, hooks },
          st,
          startGraph,
          (delta) => {
            tokens += delta;
          },
        );
        let mapStep = await mapIter.next();
        while (!mapStep.done) {
          yield await commit('running', mapStep.value.type, 'recorded', mapStep.value.metadata);
          mapStep = await mapIter.next();
        }
        const mapOutcome = mapStep.value;
        output = { results: mapOutcome.results };
        appendMapResultsMessage(st, lastMsg, mapOutcome.results);
        clearQueuedMap(st);
        yield await commit('running', 'map.completed', 'recorded', {
          nodeId: cur,
          ok: mapOutcome.results.filter((r) => !r.error).length,
          failed: mapOutcome.results.filter((r) => r.error).length,
          timedOut: mapOutcome.timedOut || undefined,
        });
      } catch (err) {
        clearQueuedMap(st);
        const code =
          err &&
          typeof err === 'object' &&
          typeof (
            err as {
              code?: unknown;
            }
          ).code === 'string'
            ? (
                err as {
                  code: string;
                }
              ).code
            : 'map_failed';
        const message = err instanceof Error && err.message ? err.message : 'map failed';
        if (code === 'map_timeout') {
          const e = await commit('timed_out', 'run.failed', 'recorded', { code, message });
          yield e;
          break;
        }
        const e = await commit('failed', 'run.failed', 'recorded', { code, message });
        yield e;
        throw Object.assign(new Error(message), { code });
      }
    } else if (node.type === 'control:wait') {
      if (opts.headless) {
        const message = sandboxDenyText('wait', 'user input');
        const e = await commit('failed', 'run.failed', 'recorded', {
          code: 'headless_blocked',
          message,
        });
        yield e;
        throw Object.assign(new Error(message), { code: 'headless_blocked' });
      }
      let preparedWait: ReturnType<typeof prepareWait>;
      try {
        preparedWait = prepareWait(node as WaitNodeSpec, slots);
      } catch (err) {
        const code =
          err &&
          typeof err === 'object' &&
          typeof (
            err as {
              code?: unknown;
            }
          ).code === 'string'
            ? (
                err as {
                  code: string;
                }
              ).code
            : 'wait_failed';
        const message = err instanceof Error && err.message ? err.message : 'wait failed';
        const e = await commit('failed', 'run.failed', 'recorded', { code, message });
        yield e;
        throw Object.assign(new Error(message), { code });
      }
      delete st.$resume;
      const snap = mkSnap(ctx(), 'waiting');
      snap.cursor.interrupt = {
        interruptId: preparedWait.interruptId,
        reason: preparedWait.reason,
        resumeSchema: preparedWait.resumeSchema,
        nodeId: cur,
        source: preparedWait.source,
        output,
        waitMode: preparedWait.mode,
        onTimeout: preparedWait.onTimeout,
      };
      if (preparedWait.wakeKey !== undefined) {
        snap.cursor.interrupt.wakeKey = preparedWait.wakeKey;
      }
      if (preparedWait.fireAt !== undefined) {
        snap.cursor.timers = [{ id: preparedWait.interruptId, fireAt: preparedWait.fireAt }];
      }
      seq += 1;
      const ev: Event = { ...mkEv(ctx(), 'wait.started'), agentId: agent.id };
      ev.metadata = {
        interruptId: preparedWait.interruptId,
        reason: preparedWait.reason,
        resumeSchema: preparedWait.resumeSchema,
        source: preparedWait.source,
        mode: preparedWait.mode,
        fireAt: preparedWait.fireAt,
        onTimeout: preparedWait.onTimeout,
        wakeKey: preparedWait.wakeKey,
      };
      await opts.state.commit(snap, [ev], { kind: 'recorded', sequence: seq });
      yield ev;
      if (traceOn) {
        yield await commit(
          'running',
          'graph.trace',
          'recorded',
          graphTraceCompletedPayload({
            node,
            nodeId: cur,
            durationMs: Date.now() - traceStartedAt,
            output,
            model: traceModel,
            status: 'waiting',
          }),
        );
      }
      break;
    } else if (node.type === 'control:yield') {
      const e = await commit('failed', 'run.failed', 'recorded', {
        code: 'yield_outside_map',
        message: 'control:yield is only valid inside control:map body',
      });
      yield e;
      throw Object.assign(new Error('yield_outside_map'), { code: 'yield_outside_map' });
    } else {
      const e = await commit('failed', 'run.failed', 'recorded', {
        code: 'node_unsupported',
        nodeType: node.type,
      });
      yield e;
      throw Object.assign(new Error(`unsupported node type: ${node.type}`), {
        code: 'node_unsupported',
      });
    }
    if (traceOn) {
      yield await commit(
        'running',
        'graph.trace',
        'recorded',
        graphTraceCompletedPayload({
          node,
          nodeId: cur,
          durationMs: Date.now() - traceStartedAt,
          output,
          model: traceModel,
        }),
      );
    }
    nodeSteps.set(cur, (nodeSteps.get(cur) ?? 0) + 1);
    steps += 1;
    if (entryResumeActive) {
      delete st.$resume;
    }
    await emitHook(hooks, 'NodeEnd', { node: { id: cur, type: node.type } });
    if (closingPhase === 'done') {
      const byLength = closingReason === 'length';
      const e = await commit(byLength ? 'failed' : 'budget_exceeded', 'run.failed', 'recorded', {
        code: byLength ? 'output_limit_exceeded' : 'budget_exceeded',
        message: byLength
          ? 'output limit exceeded: the answer was cut off'
          : 'budget exhausted: the closing report is in the final answer',
        ...(closingReport === '' ? {} : { text: closingReport }),
      });
      yield e;
      break;
    }
    const over = overBudget();
    const finishesNow = node.type === 'llm:generate' && finishesAfterAnswer(cur);
    if (over && !suppressBudgetStop() && !finishesNow) {
      const closing =
        agent.budget?.closeOnExhaustion === true &&
        closingPhase === 'none' &&
        Object.values(plan.nodes).some((n) => n.type === 'llm:generate');
      const policy = opts.headless === true ? 'error' : (agent.budget?.policy ?? 'error');
      const parksForAsk = closingPhase === 'none' && !closing && policy === 'ask';
      if (!closing && !parksForAsk) {
        for (const ev of await repairBeforeExit()) {
          yield ev;
        }
      }
      const outcome = await budgetStop(over);
      yield outcome.event;
      if (outcome.stop) {
        break;
      }
    }
    if (loopGuard.streak >= STOP_AFTER_IDENTICAL_CALLS) {
      yield await commit('failed', 'loop.exceeded', 'recorded', {
        tool: loopGuard.tool,
        repeats: loopGuard.streak,
        signature: loopGuard.signature,
      });
      yield await commit('failed', 'run.failed', 'recorded', {
        code: 'loop_exceeded',
        message: `tool "${loopGuard.tool}" was called with identical arguments ${loopGuard.streak} times in a row`,
      });
      break;
    }
    if (loopGuard.failureStreak >= STOP_AFTER_SAME_FAILURES) {
      yield await commit('failed', 'loop.exceeded', 'recorded', {
        tool: loopGuard.failureTool,
        repeats: loopGuard.failureStreak,
        signature: loopGuard.failureSignature,
        reason: 'same_failure',
        errorPreview: loopGuard.failureError,
      });
      yield await commit('failed', 'run.failed', 'recorded', {
        code: 'loop_exceeded',
        message: `tool "${loopGuard.failureTool}" failed with the same error ${loopGuard.failureStreak} times in a row: ${loopGuard.failureError}`,
      });
      break;
    }
    const edgeSlots = graphSlots(opts, st, input, output);
    let matched: ReturnType<typeof matchOutgoingEdge>;
    try {
      matched = matchOutgoingEdge(plan.edgesByFrom.get(cur) ?? [], edgeSlots);
    } catch (err) {
      const e = await commit('failed', 'run.failed');
      yield e;
      throw err;
    }
    if (!matched) {
      const e = await commit('failed', 'run.failed');
      yield e;
      throw Object.assign(new Error('no_matching_edge'), { code: 'no_matching_edge' });
    }
    if (traceOn) {
      yield await commit('running', 'graph.trace', 'recorded', {
        phase: 'edge',
        fromNodeId: cur,
        toNodeId: matched.to,
        ...(matched.when !== undefined ? { when: matched.when } : {}),
      });
    }
    cur = matched.to;
    delete st.$resume;
  }
}
