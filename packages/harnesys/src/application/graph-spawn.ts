import { isAbsolute } from 'node:path';
import { type WorkspaceRef, WorkspaceRefSchema } from '@harnesys/contracts';
import { EVENT_TYPES, RUN_TERMINAL_EVENT_TYPES, SPAWN_ITEM_LIMIT } from '../constants.ts';
import {
  type AgentBudget,
  type AgentDefinition,
  DEFAULT_MAX_STOP_ATTEMPTS,
  type NodePlacement,
} from '../domain/agent-definition.ts';
import { codedRunError } from '../domain/errors.ts';
import type { Expr } from '../domain/expr.ts';
import type { Cursor, CursorInterrupt, Event, Snapshot } from '../domain/snapshot.ts';
import type { AgentRosterEntry, AgentsResolve } from '../ports/create-runtime.ts';
import type { DelegatedAccess, DelegatedSourceLevel } from '../ports/delegated-access.ts';
import type { PermissionMap } from '../ports/permissions.ts';
import type { RuntimeState } from '../ports/runtime-state.ts';
import {
  isSideEffect,
  MUTATING_SIDE_EFFECTS,
  type SpawnEffectEntry,
  type SpawnEffectsJournal,
  type SpawnToolUse,
  type ToolDefinition,
} from '../ports/tools.ts';
import {
  bindCapabilitySetTools,
  capabilityNoteProviders,
  makeLoadSkillServiceTools,
} from './agent-identity.ts';
import { formatAgentTargets, resolveAgentTarget } from './agent-target-resolve.ts';
import { capabilityDigest } from './capability-digest.ts';
import type { CapabilitySet, CapabilityUniverse } from './capability-set.ts';
import { headlessUniverse, projectToolRegistry, resolveCapabilitySet } from './capability-set.ts';
import { compileOrThrow, type Plan } from './compile.ts';
import { evalExpr } from './expr-eval.ts';
import type { GraphOpts } from './graph.ts';
import type { HookOutcome } from './hooks/bus.ts';
import {
  emitHook,
  hookBlockEffect,
  hookContextText,
  hookStopEffect,
  stopHookBlockMessage,
  withHookContextPrefix,
} from './hooks/emit-hook.ts';
import { stampMessageSource } from './message-source.ts';
import { childPermissions, validateToolPolicyMap } from './permissions.ts';
import { finalProviderMessage, isProviderError, providerErrorCode } from './provider-error.ts';
import { type DeniedToolEntry, deniedToolsList } from './tool-approve-checkpoint.ts';
import { isAutoGrantedService } from './tool-availability.ts';
import { createLoadToolsTool } from './tools/create-load-tools-tool.ts';
import { LOAD_TOOLS_NAME } from './tools/exposure.ts';
export interface SpawnCall {
  agentId: string;
  spawnId?: string;
  modeId?: string;
  input: unknown;
  budget?: AgentBudget;
  permissions?: PermissionMap;
  placement?: NodePlacement;
  workspace?: WorkspaceRef;
  sourceIds?: string[];
  sourceLevels?: Record<string, DelegatedSourceLevel>;
}
export const WORK_RESULT_EVENT = 'work.completed';
export interface SpawnBudgetHit {
  kind: 'steps' | 'tokens' | 'deadline';
  limit: number;
  used: number;
  closingStep: boolean;
}
export interface SpawnCallError {
  code: string;
  message: string;
}
export interface SpawnResultItem {
  agentId: string;
  spawnId: string;
  output: unknown;
  error?: SpawnCallError;
  blocked?: DeniedToolEntry[];
  budget?: SpawnBudgetHit;
  quota?: AgentBudget;
  usage?: SpawnUsage;
  effects?: SpawnEffectsJournal;
  caps?: string[];
  toolUse?: SpawnToolUse;
}
export interface SpawnUsage {
  steps: number;
  tokens: number;
}
export type SpawnDeniedItem = SpawnResultItem & {
  error: SpawnCallError;
};
export interface SpawnNodeSpec {
  type: 'control:spawn';
  calls: Expr;
}
export interface SpawnSlots {
  input: unknown;
  state: Record<string, unknown>;
  output: unknown;
  resume: unknown;
}
export interface SpawnNodeOutcome {
  background: BackgroundSpawnHandle[];
}
export interface SpawnTarget {
  call: SpawnCall;
  def: AgentDefinition;
  spawnId: string;
  quota?: AgentBudget;
  runtimeOnly?: boolean;
}
export interface PreparedSpawn {
  targets: SpawnTarget[];
  denied: SpawnDeniedItem[];
}
export type ChildRunner = (opts: GraphOpts) => AsyncIterable<Event>;
export interface ChildAbortRegistry {
  register(spawnId: string, controller: AbortController): void;
  release(spawnId: string): void;
  abort(spawnId: string, reason?: unknown): boolean;
}
export interface BackgroundSpawnHandle {
  runId: string;
  threadId: string;
  spawnId: string;
  agentId: string;
  agentName?: string;
  status: 'running' | 'done' | 'failed';
  output?: unknown;
  error?: SpawnCallError;
  blocked?: DeniedToolEntry[];
  budget?: SpawnBudgetHit;
  quota?: AgentBudget;
  usage?: SpawnUsage;
  effects?: SpawnEffectsJournal;
  caps?: string[];
  toolUse?: SpawnToolUse;
  lastActivityAt: number;
}
export interface BackgroundSpawnRegistry {
  track(input: {
    runId: string;
    threadId: string;
    spawnId: string;
    agentId: string;
    agentName?: string;
    controller: AbortController;
    run: (signal: AbortSignal) => Promise<SpawnResultItem>;
  }): Promise<BackgroundSpawnHandle>;
  isTracked(runId: string, spawnId: string): boolean;
  hasRunning(): boolean;
  list(runId: string): BackgroundSpawnHandle[];
  listByThread(threadId: string): BackgroundSpawnHandle[];
  abortRun(runId: string, reason?: unknown): void;
  abortSpawn(spawnId: string, reason?: unknown): boolean;
  abortAll(reason?: unknown): void;
  compact?(runId: string, spawnId: string): void;
}
export interface BackgroundReportInput {
  runId: string;
  threadId: string;
  spawnId: string;
  agentId: string;
  parentAgentId: string;
  agentName?: string;
  output?: unknown;
  error?: SpawnCallError;
  blocked?: DeniedToolEntry[];
  budget?: SpawnBudgetHit;
  quota?: AgentBudget;
  usage?: SpawnUsage;
  effects?: SpawnEffectsJournal;
  caps?: string[];
  toolUse?: SpawnToolUse;
}
export interface ChildFailureEventInput {
  spawnId: string;
  agentId: string;
  sessionId: string;
  code: string;
  message: string;
}
export function childFailureEvent(input: ChildFailureEventInput): Event {
  return {
    eventId: crypto.randomUUID(),
    type: EVENT_TYPES.RUN_FAILED,
    timestamp: Date.now(),
    sessionId: input.sessionId,
    runId: input.spawnId,
    agentId: input.agentId,
    sequence: 0,
    metadata: { code: input.code, message: input.message },
  };
}
export function parseSpawnBudget(raw: unknown): {
  budget?: AgentBudget;
  error?: string;
} {
  if (raw === undefined || raw === null) {
    return {};
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'budget must be an object' };
  }
  const rec = raw as Record<string, unknown>;
  for (const key of ['maxTokens', 'deadlineMs'] as const) {
    if (rec[key] !== undefined) {
      return {
        error: `budget.${key} is not allowed for spawns: cap children by maxSteps only`,
      };
    }
  }
  for (const key of Object.keys(rec)) {
    if (key === 'maxSteps') {
      continue;
    }
    return {
      error: `budget.${key} is not allowed for spawns: cap children by maxSteps only`,
    };
  }
  const maxSteps = rec.maxSteps;
  if (maxSteps === undefined) {
    return { error: 'budget.maxSteps is required: cap children by maxSteps only' };
  }
  if (
    typeof maxSteps !== 'number' ||
    !Number.isFinite(maxSteps) ||
    maxSteps < 1 ||
    !Number.isInteger(maxSteps)
  ) {
    return { error: 'budget.maxSteps must be a positive integer' };
  }
  return { budget: { maxSteps } };
}
export function parseSpawnPermissions(raw: unknown): {
  permissions?: PermissionMap;
  error?: string;
} {
  if (raw === undefined || raw === null) {
    return {};
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'permissions must be an object' };
  }
  const parsed = validateToolPolicyMap(raw);
  if ('error' in parsed) {
    return { error: parsed.error };
  }
  return parsed.map === undefined ? {} : { permissions: parsed.map };
}
function parsePlacement(raw: unknown, label: string): NodePlacement | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw codedRunError('placement_conflict', `${label} must be an object`);
  }
  const rec = raw as Record<string, unknown>;
  const placement: NodePlacement = {};
  if (rec.node !== undefined) {
    if (typeof rec.node !== 'string' || !rec.node) {
      throw codedRunError('placement_conflict', `${label}.node must be string`);
    }
    placement.node = rec.node;
  }
  if (rec.tag !== undefined) {
    if (typeof rec.tag !== 'string' || !rec.tag) {
      throw codedRunError('placement_conflict', `${label}.tag must be string`);
    }
    placement.tag = rec.tag;
  }
  if (rec.sameAsParent !== undefined) {
    if (typeof rec.sameAsParent !== 'boolean') {
      throw codedRunError('placement_conflict', `${label}.sameAsParent must be boolean`);
    }
    placement.sameAsParent = rec.sameAsParent;
  }
  if (placement.node !== undefined && placement.tag !== undefined) {
    throw codedRunError('placement_conflict', `${label} cannot set node and tag together`);
  }
  return placement;
}
export function parseSpawnWorkspace(raw: unknown, label: string): WorkspaceRef | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const parsed = WorkspaceRefSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const at = issue === undefined ? '' : `${issue.path.join('.')}: ${issue.message}`;
    throw codedRunError(
      'spawn_workspace_invalid',
      `${label}.workspace is invalid${at === '' ? '' : ` (${at})`} (spawn_workspace_invalid)`,
    );
  }
  if (parsed.data.kind === 'folder' && !isAbsolute(parsed.data.path)) {
    throw codedRunError(
      'spawn_workspace_invalid',
      `${label}.workspace folder must be absolute: ${parsed.data.path} (spawn_workspace_invalid)`,
    );
  }
  return parsed.data;
}
export function parseSpawnSourceIds(raw: unknown, label: string): string[] | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!Array.isArray(raw)) {
    throw codedRunError(
      'spawn_sources_invalid',
      `${label}.sourceIds must be an array (spawn_sources_invalid)`,
    );
  }
  const out: string[] = [];
  for (const id of raw) {
    if (typeof id !== 'string' || !id) {
      throw codedRunError(
        'spawn_sources_invalid',
        `${label}.sourceIds must contain strings (spawn_sources_invalid)`,
      );
    }
    if (!out.includes(id)) {
      out.push(id);
    }
  }
  return out;
}
export function parseSpawnSourceLevels(
  raw: unknown,
  sourceIds: string[] | undefined,
  label: string,
): Record<string, DelegatedSourceLevel> | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw codedRunError(
      'spawn_source_levels_invalid',
      `${label}.sourceLevels must be an object (spawn_source_levels_invalid)`,
    );
  }
  const out: Record<string, DelegatedSourceLevel> = {};
  for (const [id, level] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || (level !== 'read' && level !== 'edit')) {
      throw codedRunError(
        'spawn_source_levels_invalid',
        `${label}.sourceLevels.${id || '<empty>'} must be read|edit (spawn_source_levels_invalid)`,
      );
    }
    if (sourceIds !== undefined && !sourceIds.includes(id)) {
      throw codedRunError(
        'spawn_source_levels_invalid',
        `${label}.sourceLevels.${id} is not listed in sourceIds (spawn_source_levels_invalid)`,
      );
    }
    out[id] = level;
  }
  return out;
}
function parseCalls(raw: unknown): SpawnCall[] {
  if (!Array.isArray(raw)) {
    throw codedRunError('spawn_calls_shape', 'calls must be array');
  }
  if (raw.length > SPAWN_ITEM_LIMIT) {
    throw codedRunError('spawn_item_limit', `spawn calls exceed limit ${SPAWN_ITEM_LIMIT}`);
  }
  return raw.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw codedRunError('spawn_calls_shape', `calls[${idx}] must be object`);
    }
    const rec = item as Record<string, unknown>;
    if (typeof rec.agentId !== 'string' || !rec.agentId) {
      throw codedRunError('spawn_calls_shape', `calls[${idx}].agentId must be string`);
    }
    if (rec.modeId !== undefined && (typeof rec.modeId !== 'string' || !rec.modeId)) {
      throw codedRunError('spawn_calls_shape', `calls[${idx}].modeId must be string`);
    }
    const parsed = parseSpawnBudget(rec.budget);
    if (parsed.error !== undefined) {
      throw codedRunError('spawn_budget_invalid', `calls[${idx}].${parsed.error}`);
    }
    if (parsed.budget === undefined) {
      throw codedRunError(
        'spawn_budget_required',
        `calls[${idx}].budget is required: children run in a sandbox, do not prompt for budget, and are capped per call by maxSteps only, independent of the parent's own budget — an uncapped child could outlive the delegation. Set maxSteps for this child.`,
      );
    }
    const parsedPermissions = parseSpawnPermissions(rec.permissions);
    if (parsedPermissions.error !== undefined) {
      throw codedRunError('spawn_calls_shape', `calls[${idx}].${parsedPermissions.error}`);
    }
    const placement = parsePlacement(rec.placement, `calls[${idx}].placement`);
    const workspace = parseSpawnWorkspace(rec.workspace, `calls[${idx}]`);
    const sourceIds = parseSpawnSourceIds(rec.sourceIds, `calls[${idx}]`);
    const sourceLevels = parseSpawnSourceLevels(rec.sourceLevels, sourceIds, `calls[${idx}]`);
    return {
      agentId: rec.agentId,
      ...(typeof rec.spawnId === 'string' && rec.spawnId ? { spawnId: rec.spawnId } : {}),
      ...(typeof rec.modeId === 'string' && rec.modeId ? { modeId: rec.modeId } : {}),
      input: rec.input,
      ...(parsed.budget !== undefined ? { budget: parsed.budget } : {}),
      ...(parsedPermissions.permissions !== undefined
        ? { permissions: parsedPermissions.permissions }
        : {}),
      ...(placement !== undefined ? { placement } : {}),
      ...(workspace !== undefined ? { workspace } : {}),
      ...(sourceIds !== undefined ? { sourceIds } : {}),
      ...(sourceLevels !== undefined ? { sourceLevels } : {}),
    };
  });
}
interface ResolvedTargets {
  targets: SpawnTarget[];
  denied: SpawnDeniedItem[];
}
function resolveTargets(
  calls: SpawnCall[],
  agents: AgentsResolve,
  parent: AgentDefinition,
  attempted: ReadonlySet<string>,
): ResolvedTargets {
  const runAgentId = parent.id;
  const targets: SpawnTarget[] = [];
  const denied: SpawnDeniedItem[] = [];
  const roster: AgentRosterEntry[] = agents.list?.(parent) ?? [];
  const visible = roster.filter((entry) => entry.parentId == null || entry.parentId === runAgentId);
  const deny = (agentId: string, message: string, code: string = 'spawn_target_missing'): void => {
    denied.push({
      agentId,
      spawnId: crypto.randomUUID(),
      output: null,
      error: { code, message },
    });
  };
  for (const call of calls) {
    const rosterEntry = roster.find((e) => e.id === call.agentId);
    const foreign =
      rosterEntry !== undefined &&
      rosterEntry.parentId != null &&
      rosterEntry.parentId !== runAgentId;
    let def = foreign ? undefined : agents.resolve(call.agentId, parent);
    if (!def && rosterEntry === undefined && visible.length > 0) {
      const hit = resolveAgentTarget(call.agentId, visible);
      if ('error' in hit) {
        deny(call.agentId, hit.error);
        continue;
      }
      def = agents.resolve(hit.id, parent);
    }
    if (!def) {
      const available = visible.length > 0 ? formatAgentTargets(visible) : '(none)';
      deny(call.agentId, `unknown spawn target "${call.agentId}". Available agents: ${available}`);
      continue;
    }
    if (call.modeId !== undefined) {
      if (agents.modeIds === undefined) {
        deny(
          call.agentId,
          `mode "${call.modeId}" cannot be applied: this host does not expose agent modes for spawn (spawn_mode_missing)`,
          'spawn_mode_missing',
        );
        continue;
      }
      if (!agents.modeIds(def.id).includes(call.modeId)) {
        deny(
          call.agentId,
          `unknown mode "${call.modeId}" for spawn target "${def.id}" (spawn_mode_missing)`,
          'spawn_mode_missing',
        );
        continue;
      }
      def = agents.resolve(def.id, parent, call.modeId) ?? def;
    }
    const persistedId = call.spawnId ?? crypto.randomUUID();
    const spawnId = attempted.has(persistedId) ? crypto.randomUUID() : persistedId;
    const targetEntry = roster.find((entry) => entry.id === def.id) ?? rosterEntry;
    const namedDef =
      def.name === undefined && targetEntry !== undefined
        ? { ...def, name: targetEntry.name }
        : def;
    targets.push({
      call: { ...call, spawnId },
      def: namedDef,
      spawnId,
      ...(targetEntry?.plugin !== undefined ? { runtimeOnly: true } : {}),
    });
  }
  return { targets, denied };
}
function spawnBudgetHit(
  snap: Snapshot | null | undefined,
  b: AgentBudget | undefined,
  closingStep: boolean,
): SpawnBudgetHit | undefined {
  const cb = snap?.cursor.budget;
  if (b === undefined || cb === undefined) {
    return undefined;
  }
  if (b.maxSteps !== undefined && cb.steps >= b.maxSteps) {
    return { kind: 'steps', limit: b.maxSteps, used: cb.steps, closingStep };
  }
  if (b.maxTokens !== undefined && cb.tokens >= b.maxTokens) {
    return { kind: 'tokens', limit: b.maxTokens, used: cb.tokens, closingStep };
  }
  if (b.deadlineMs !== undefined) {
    const used = Date.now() - cb.startedAt;
    if (used >= b.deadlineMs) {
      return { kind: 'deadline', limit: b.deadlineMs, used, closingStep };
    }
  }
  return undefined;
}
export function composedReportOf(state: Record<string, unknown>): unknown {
  const msgs = state.messages;
  if (!Array.isArray(msgs) || msgs.length === 0) {
    return undefined;
  }
  const last = msgs[msgs.length - 1];
  if (last === null || typeof last !== 'object') {
    return undefined;
  }
  const rec = last as { role?: unknown; content?: unknown };
  if (rec.role !== 'assistant' || typeof rec.content !== 'string' || rec.content.trim() === '') {
    return undefined;
  }
  return last;
}
function childOutputFromState(state: Record<string, unknown>): unknown {
  const msgs = state.messages;
  if (Array.isArray(msgs) && msgs.length > 0) {
    return msgs[msgs.length - 1];
  }
  return state;
}
function usageOf(snap: Snapshot | null): SpawnUsage {
  const cb = snap?.cursor.budget;
  return { steps: cb?.steps ?? 0, tokens: cb?.tokens ?? 0 };
}
function errorCodeOf(err: unknown): string {
  if (err && typeof err === 'object' && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  return 'spawn_child_failed';
}
function errorMessageOf(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'spawn child failed';
}
const EFFECTS_MAX_ENTRIES = 32;
const EFFECT_NOTE_MAX_CHARS = 140;

function effectNoteOf(output: unknown): string | undefined {
  if (typeof output !== 'string' || output.trim() === '') {
    return undefined;
  }
  const flat = output.replace(/\s+/g, ' ').trim();
  return flat.length > EFFECT_NOTE_MAX_CHARS ? `${flat.slice(0, EFFECT_NOTE_MAX_CHARS)}…` : flat;
}
function createEffectCollector() {
  const entries: SpawnEffectEntry[] = [];
  const used = new Set<string>();
  let total = 0;
  return {
    add(ev: Event): void {
      if (ev.type !== EVENT_TYPES.TOOL_COMPLETED && ev.type !== EVENT_TYPES.TOOL_FAILED) {
        return;
      }
      const meta = ev.metadata as Record<string, unknown> | undefined;
      const name = typeof meta?.name === 'string' ? meta.name : '';
      if (name !== '') {
        used.add(name);
      }
      const sideEffect = meta?.sideEffect;
      if (!isSideEffect(sideEffect) || !MUTATING_SIDE_EFFECTS.includes(sideEffect)) {
        return;
      }
      total += 1;
      if (entries.length < EFFECTS_MAX_ENTRIES) {
        const note = effectNoteOf(meta?.output);
        entries.push({
          tool: name,
          ok: ev.type === EVENT_TYPES.TOOL_COMPLETED,
          ...(note !== undefined ? { note } : {}),
        });
      }
    },
    usedTools(): string[] {
      return [...used];
    },
    absorb(names: Iterable<string>): void {
      for (const name of names) {
        if (name !== '') {
          used.add(name);
        }
      }
    },
    journal(): SpawnEffectsJournal | undefined {
      if (total === 0) {
        return undefined;
      }
      return { entries, omitted: total - entries.length };
    },
  };
}
function usedNamesFromState(state: Record<string, unknown> | undefined): string[] {
  const messages = Array.isArray(state?.messages) ? (state?.messages as readonly unknown[]) : [];
  const names = new Set<string>();
  for (const item of messages) {
    const msg = item as { role?: string; name?: string; toolCalls?: readonly { name?: string }[] };
    if (msg.role === 'tool' && typeof msg.name === 'string') {
      names.add(msg.name);
    }
    for (const call of msg.toolCalls ?? []) {
      if (typeof call.name === 'string') {
        names.add(call.name);
      }
    }
  }
  return [...names];
}
const SPAWN_ABORTED_ERROR: SpawnCallError = {
  code: 'spawn_aborted',
  message: 'spawn aborted before the child finished',
};
interface QuotaProp {
  quota?: AgentBudget;
}
function quotaProp(target: SpawnTarget): QuotaProp {
  return target.quota === undefined ? {} : { quota: target.quota };
}
function delegatedAskError(
  target: SpawnTarget,
  interrupt: CursorInterrupt | undefined,
  unavailableReason?: string,
): SpawnResultItem {
  const tool = interrupt?.tool?.name;
  const operation = interrupt?.tool?.operation;
  const file = interrupt?.tool?.subject?.file;
  const reason = interrupt?.reason ?? 'permission ask';
  const label =
    tool === undefined
      ? reason
      : `${tool}${operation === undefined ? '' : ` (${operation})`} — ${reason}`;
  const location = file === undefined ? '' : ` on ${file.path} (${file.action})`;
  const advice =
    file === undefined
      ? 'grant permissions upfront via the spawn call'
      : "the path is outside the child's allowed roots — children inherit your shared sources by default; narrow them with sourcePaths/sourceLevels or change the run root with workspace, or add a file access rule; a read tool policy alone does not grant it, and a child can never exceed your own file access";
  const unavailable =
    unavailableReason === undefined ? '' : ` (no approval channel: ${unavailableReason})`;
  return {
    agentId: target.call.agentId,
    spawnId: target.spawnId,
    ...quotaProp(target),
    output: null,
    error: {
      code: 'delegated_ask',
      message: `background child requested a permission ask: ${label}${location}${unavailable}; ${advice}`,
    },
    ...(tool !== undefined
      ? {
          blocked: [{ tool, reason: operation === undefined ? reason : `${operation}: ${reason}` }],
        }
      : {}),
  };
}
export interface InheritedUniverseOptions {
  headless?: boolean;
  permissions?: PermissionMap;
  hostTools?: 'mcp' | 'all';
}
export function inheritedCapabilityUniverse(
  parent: GraphOpts,
  childDef: AgentDefinition,
  opts: InheritedUniverseOptions = {},
): CapabilityUniverse {
  const outputs = [...(parent.packOutputs?.values() ?? [])];
  const registrations = outputs.map((entry) => entry.reg);
  const packToolNames = new Set<string>();
  for (const output of outputs) {
    for (const tool of output.tools) {
      packToolNames.add(tool.name);
    }
    for (const meta of output.reg.pack.meta.tools) {
      packToolNames.add(meta.name);
    }
  }
  const hostTools = (): Map<string, ToolDefinition> => {
    if (opts.hostTools === 'all') {
      return new Map([...parent.toolRegistry].filter(([name]) => !packToolNames.has(name)));
    }
    if (outputs.length === 0) {
      return new Map(parent.toolRegistry);
    }
    return new Map(
      [...parent.toolRegistry].filter(([, def]) => def.operations?.includes('mcp') === true),
    );
  };
  const baseRegistry = hostTools();
  const fsSkills = parent.skills;
  return {
    registrations,
    baseRegistry,
    roster: parent.agents.list?.(childDef) ?? [],
    ...(fsSkills !== undefined ? { fsSkills } : {}),
    makeLoadTools: (registry) => createLoadToolsTool(projectToolRegistry(registry)),
    makeLoadSkill: (packOutputs) =>
      makeLoadSkillServiceTools(childDef, fsSkills, packOutputs, undefined, {
        openAccess: parent.universe?.skillsPolicy === 'open',
        sanctioned: new Set([
          ...(childDef.modeSkills ?? []),
          ...(childDef.skills ?? []),
          ...(childDef.requestedSkills ?? []),
        ]),
      }),
    ...(parent.universe?.skillsPolicy !== undefined
      ? { skillsPolicy: parent.universe.skillsPolicy }
      : {}),
    ...(parent.universe?.skillsEnabled !== undefined
      ? { skillsEnabled: parent.universe.skillsEnabled }
      : {}),
    ...(opts.headless === true ? { headless: true } : {}),
    ...(opts.permissions !== undefined ? { permissions: opts.permissions } : {}),
  };
}
function spawnAccessOverrideRequested(target: SpawnTarget): boolean {
  const call = target.call;
  return (
    (call.workspace !== undefined && call.workspace.kind !== 'inherit') ||
    call.sourceIds !== undefined ||
    call.sourceLevels !== undefined
  );
}
async function resolveSpawnAccess(
  parent: GraphOpts,
  target: SpawnTarget,
): Promise<{ access?: DelegatedAccess; error?: SpawnCallError }> {
  const resolver = parent.delegatedAccessFor;
  if (resolver === undefined) {
    if (!spawnAccessOverrideRequested(target)) {
      return {};
    }
    return {
      error: {
        code: 'spawn_access_unsupported',
        message:
          'this run cannot resolve a delegated workspace/source override: the host does not provide delegated access resolution for spawned children',
      },
    };
  }
  try {
    const access = await resolver({
      agent: target.def,
      ...(target.call.workspace !== undefined ? { workspace: target.call.workspace } : {}),
      ...(target.call.sourceIds !== undefined ? { sourceIds: target.call.sourceIds } : {}),
      ...(target.call.sourceLevels !== undefined ? { sourceLevels: target.call.sourceLevels } : {}),
    });
    return { access };
  } catch (err) {
    return { error: { code: errorCodeOf(err), message: errorMessageOf(err) } };
  }
}
function hookStopExhaustedEvent(input: {
  spawnId: string;
  agentId: string;
  sessionId: string;
  sequence: number;
  reason: string;
  attempts: number;
  maxStopAttempts: number;
}): Event {
  return {
    eventId: crypto.randomUUID(),
    type: EVENT_TYPES.HOOK_STOP_EXHAUSTED,
    timestamp: Date.now(),
    sessionId: input.sessionId,
    runId: input.spawnId,
    agentId: input.agentId,
    sequence: input.sequence,
    metadata: {
      reason: input.reason,
      attempts: input.attempts,
      maxStopAttempts: input.maxStopAttempts,
    },
  };
}

async function resumeChildAfterStopBlock(input: {
  childState: RuntimeState;
  snap: Snapshot;
  reason: string;
  attempt: number;
  maxStopAttempts: number;
}): Promise<boolean> {
  const lastLlmNodeId = input.snap.cursor.lastLlmNodeId;
  if (lastLlmNodeId === undefined) {
    return false;
  }
  const state = input.snap.state as Record<string, unknown>;
  const messages = Array.isArray(state.messages) ? [...state.messages] : [];
  const message: Record<string, unknown> = {
    role: 'user',
    content: stopHookBlockMessage(input.reason, input.attempt, input.maxStopAttempts),
  };
  stampMessageSource(message, null);
  messages.push(message);
  const sequence = input.snap.sequence + 1;
  const cursor: Cursor = {
    ...input.snap.cursor,
    nodes: {
      [lastLlmNodeId]: {
        phase: 'executing',
        nodeExecutionId: `${input.snap.runId}:${lastLlmNodeId}:${sequence}`,
      },
    },
    lastLlmNodeId,
    stopAttempts: input.attempt,
  };
  await input.childState.commit(
    {
      ...input.snap,
      sequence,
      status: 'running',
      state: { ...state, messages },
      cursor,
    },
    [],
    { kind: 'recorded', sequence },
  );
  return true;
}

async function runOneChild(input: {
  parent: GraphOpts;
  target: SpawnTarget;
  runChild: ChildRunner;
  signal: AbortSignal;
}): Promise<SpawnResultItem> {
  const { parent, target, runChild, signal } = input;
  const childState: RuntimeState = parent.state.child(target.spawnId);
  let terminalEventSeen = false;
  const journalTerminalFallback = (error: SpawnCallError | undefined): void => {
    if (error === undefined || terminalEventSeen) {
      return;
    }
    parent.childJournal?.(
      target.spawnId,
      childFailureEvent({
        spawnId: target.spawnId,
        agentId: target.def.id,
        sessionId: childState.sessionId,
        code: error.code,
        message: error.message,
      }),
    );
  };
  const accessResolution = await resolveSpawnAccess(parent, target);
  if (accessResolution.error !== undefined) {
    journalTerminalFallback(accessResolution.error);
    return {
      agentId: target.call.agentId,
      spawnId: target.spawnId,
      ...quotaProp(target),
      output: null,
      error: accessResolution.error,
    };
  }
  const access = accessResolution.access;
  for (const warning of access?.warnings ?? []) {
    parent.logger?.warn(`[delegated-access] ${warning}`);
  }
  const startOutcome = await emitHook(parent.hooks, 'SubagentStart', {
    agent_type: target.call.agentId,
  });
  const childInput = withHookContextPrefix(target.call.input, hookContextText(startOutcome));
  const stopEvent = async (attempt?: number): Promise<HookOutcome | undefined> => {
    const stopAttempt = attempt ?? (await childState.load())?.cursor.stopAttempts ?? 0;
    return await emitHook(parent.hooks, 'SubagentStop', {
      agent_type: target.call.agentId,
      stop_attempt: stopAttempt,
    });
  };
  const modelInherited =
    target.def.model === undefined && parent.agent.model !== undefined
      ? { ...target.def, model: parent.agent.model }
      : target.def;
  const childBudget = target.quota;
  const childDef =
    childBudget === undefined ? modelInherited : { ...modelInherited, budget: childBudget };
  let plan: Plan;
  try {
    plan = compileOrThrow(childDef, parent.logger);
  } catch (err) {
    await stopEvent();
    const error: SpawnCallError = {
      code: 'agent_invalid',
      message: err instanceof Error && err.message ? err.message : 'child agent is invalid',
    };
    journalTerminalFallback(error);
    return {
      agentId: target.call.agentId,
      spawnId: target.spawnId,
      ...quotaProp(target),
      output: null,
      error,
    };
  }
  const childPerms = childPermissions({
    grant: target.call.permissions,
    childDef: target.def.permissions,
    parent: parent.permissions,
  });
  const childCaps: string[] = [];
  const childUniverse: CapabilityUniverse =
    parent.universe !== undefined
      ? { ...headlessUniverse(parent.universe, childPerms), mode: childDef.mode }
      : inheritedCapabilityUniverse(parent, childDef, { headless: true, permissions: childPerms });
  const childSet: CapabilitySet = resolveCapabilitySet(childDef, childUniverse);
  if (childSet.fatal.length > 0) {
    parent.logger?.warn(
      `[capabilities] spawn ${target.call.agentId}: ${childSet.fatal.join('; ')}`,
    );
  }
  const runRegistry = projectToolRegistry(childSet.registry);
  if (parent.universe === undefined && !runRegistry.has(LOAD_TOOLS_NAME)) {
    runRegistry.set(LOAD_TOOLS_NAME, createLoadToolsTool(runRegistry));
  }
  bindCapabilitySetTools(childDef, childSet, runRegistry, parent.skills);
  const childPackOutputs = childSet.packOutputs;
  childCaps.push(...capabilityDigest(childSet.explain, new Set(childSet.registry.keys())));
  const childOpts: GraphOpts = {
    agent: childDef,
    input: childInput,
    state: childState,
    runId: target.spawnId,
    permissions: childPerms,
    paths: access?.paths ?? parent.paths,
    process: access?.process ?? parent.process,
    ...(parent.modelGate !== undefined ? { modelGate: parent.modelGate } : {}),
    ...(parent.permissionGrants !== undefined ? { permissionGrants: parent.permissionGrants } : {}),
    ...(parent.autoMode !== undefined ? { autoMode: parent.autoMode } : {}),
    models: parent.models,
    fileAccess: access?.fileAccess ?? parent.fileAccess,
    ...(access?.runtime !== undefined ? { runtime: access.runtime } : {}),
    ...(parent.delegatedApprovals !== undefined
      ? { delegatedApprovals: parent.delegatedApprovals }
      : {}),
    toolRegistry: runRegistry,
    plan,
    toolMessages: parent.toolMessages,
    mergeState: parent.mergeState,
    signal,
    notes: parent.notes,
    capabilitySet: childSet,
    liveCapabilities: parent.liveCapabilities,
    capabilityNotes: capabilityNoteProviders(childSet),
    packOutputs: childPackOutputs,
    universe: childUniverse,
    skills: parent.skills,
    env: parent.env,
    agents: parent.agents,
    stream: parent.stream,
    childJournal: parent.childJournal,
    ensureChildRun: parent.ensureChildRun,
    ...(parent.steerFor ? { steerFor: parent.steerFor } : {}),
    ...(parent.ackSteerMessages ? { ackSteerMessages: parent.ackSteerMessages } : {}),
    placement: target.call.placement,
    logger: parent.logger,
    headless: true,
    ...(parent.osSandbox !== undefined ? { osSandbox: parent.osSandbox } : {}),
  };
  let blocked: DeniedToolEntry[] = [];
  let remoteOutput: { output: unknown } | undefined;
  let childFailure: { code: string; message: string } | undefined;
  let pendingTerminal: Event | undefined;
  const hasSubagentStopHook =
    parent.hooks?.bus.bindings().some((binding) => binding.event === 'SubagentStop') === true;
  const flushPendingTerminal = (): void => {
    if (pendingTerminal === undefined) {
      return;
    }
    const ev = pendingTerminal;
    pendingTerminal = undefined;
    parent.childJournal?.(target.spawnId, ev);
  };
  const readBlocked = async (): Promise<void> => {
    try {
      const snap = await childState.load();
      blocked = deniedToolsList((snap?.state as Record<string, unknown>) ?? {});
    } catch {
      blocked = [];
    }
  };
  const blockedProp = (): {
    blocked?: DeniedToolEntry[];
  } => (blocked.length > 0 ? { blocked } : {});
  const effects = createEffectCollector();
  const effectsProp = (): {
    effects?: SpawnEffectsJournal;
  } => {
    const journal = effects.journal();
    return journal === undefined ? {} : { effects: journal };
  };
  const capsProp = (): {
    caps?: string[];
  } => (childCaps.length > 0 ? { caps: childCaps } : {});
  const toolUseProp = (): {
    toolUse?: SpawnToolUse;
  } => {
    const offered = [...runRegistry.keys()].filter(
      (n) => !isAutoGrantedService(n, runRegistry.get(n)?.source),
    );
    const offeredSet = new Set(offered);
    const used = effects.usedTools().filter((n) => offeredSet.has(n));
    const usedSet = new Set(used);
    return {
      toolUse: {
        total: offered.length,
        used,
        unused: offered.filter((n) => !usedSet.has(n)),
      },
    };
  };
  try {
    await parent.ensureChildRun?.(
      target.spawnId,
      target.def.id,
      target.def.name,
      target.runtimeOnly === true,
    );
  } catch (err) {
    const error = {
      code: errorCodeOf(err),
      message: errorMessageOf(err),
    };
    journalTerminalFallback(error);
    return {
      agentId: target.call.agentId,
      spawnId: target.spawnId,
      ...quotaProp(target),
      output: null,
      error,
    };
  }
  parent.childJournal?.(target.spawnId, {
    eventId: crypto.randomUUID(),
    type: 'child.prepared',
    timestamp: Date.now(),
    sessionId: childState.sessionId,
    runId: target.spawnId,
    agentId: target.def.id,
    sequence: 0,
    ...(childCaps.length > 0 ? { metadata: { caps: childCaps } } : {}),
  });
  try {
    let attemptOpts: GraphOpts = childOpts;
    for (;;) {
      for (;;) {
        for await (const ev of runChild(attemptOpts)) {
          if (ev.type === WORK_RESULT_EVENT) {
            const meta = ev.metadata as Record<string, unknown> | undefined;
            remoteOutput = { output: meta?.output ?? null };
          }
          if (ev.type === EVENT_TYPES.RUN_FAILED) {
            const meta = ev.metadata as Record<string, unknown> | undefined;
            const message =
              typeof meta?.message === 'string' && meta.message ? meta.message : undefined;
            const code = typeof meta?.code === 'string' && meta.code ? meta.code : undefined;
            if (message !== undefined || code !== undefined) {
              childFailure = { code: code ?? 'failed', message: message ?? 'run failed' };
            }
          }
          effects.add(ev);
          if (hasSubagentStopHook && !signal.aborted && ev.type === EVENT_TYPES.RUN_COMPLETED) {
            pendingTerminal = ev;
          } else {
            parent.childJournal?.(target.spawnId, ev);
          }
          if (RUN_TERMINAL_EVENT_TYPES.has(ev.type)) {
            terminalEventSeen = true;
          }
        }
        const paused = await childState.load();
        const interrupt = paused?.cursor.interrupt;
        if (
          paused?.status !== 'needs_input' ||
          interrupt === undefined ||
          interrupt.source !== 'permission' ||
          signal.aborted
        ) {
          break;
        }
        const delegateApprovals = parent.delegatedApprovals;
        if (delegateApprovals === undefined) {
          await stopEvent();
          flushPendingTerminal();
          const result = delegatedAskError(target, interrupt);
          journalTerminalFallback(result.error);
          const blockedEntries = [...blocked, ...(result.blocked ?? [])];
          return {
            ...result,
            ...(blockedEntries.length > 0 ? { blocked: blockedEntries } : {}),
            ...effectsProp(),
            ...capsProp(),
            ...toolUseProp(),
          };
        }
        const outcome = await delegateApprovals.ask({
          runId: target.spawnId,
          threadId: parent.state.sessionId,
          parentRunId: parent.runId ?? '',
          parentAgentId: parent.agent.id,
          agentId: target.def.id,
          agentName: target.def.name ?? target.def.id,
          interruptId: interrupt.interruptId,
          interruptSource: interrupt.source,
          reason: interrupt.reason,
          ...(interrupt.tool !== undefined
            ? {
                tool: {
                  name: interrupt.tool.name,
                  input: interrupt.tool.input,
                  toolCallId: interrupt.tool.toolCallId,
                },
              }
            : {}),
          fileRuntime: {
            cwd: attemptOpts.paths?.cwd ?? '',
            runtime: parent.process?.kind === 'container' ? 'container' : 'host',
          },
          signal,
        });
        if (signal.aborted) {
          break;
        }
        if (outcome.status === 'unavailable') {
          await stopEvent();
          flushPendingTerminal();
          const result = delegatedAskError(target, interrupt, outcome.reason);
          journalTerminalFallback(result.error);
          const blockedEntries = [...blocked, ...(result.blocked ?? [])];
          return {
            ...result,
            ...(blockedEntries.length > 0 ? { blocked: blockedEntries } : {}),
            ...effectsProp(),
            ...capsProp(),
            ...toolUseProp(),
          };
        }
        const refreshed = await resolveSpawnAccess(parent, target);
        if (refreshed.error !== undefined) {
          parent.logger?.warn(
            `[delegated-access] could not refresh access after approval: ${refreshed.error.message}`,
          );
        } else if (refreshed.access !== undefined) {
          childOpts.fileAccess = refreshed.access.fileAccess;
          if (refreshed.access.paths !== undefined) {
            childOpts.paths = refreshed.access.paths;
          }
          if (refreshed.access.process !== undefined) {
            childOpts.process = refreshed.access.process;
          }
          if (refreshed.access.runtime !== undefined) {
            childOpts.runtime = refreshed.access.runtime;
          }
        }
        attemptOpts = {
          ...childOpts,
          input: null,
          startNodeId: interrupt.nodeId,
          outputHint: interrupt.output,
          resumeInterruptId: interrupt.interruptId,
          ...(outcome.status === 'approved'
            ? {
                resumePayload: {
                  approved: true,
                  ...(outcome.scope === undefined ? {} : { scope: outcome.scope }),
                },
              }
            : {
                rejected: true,
                ...(outcome.note === undefined ? {} : { resumeNote: outcome.note }),
              }),
        };
      }
      const completedSnap = await childState.load();
      if (completedSnap?.status !== 'completed') {
        break;
      }
      const attempts = completedSnap.cursor.stopAttempts ?? 0;
      const stopOutcome = await stopEvent(attempts);
      const completedRec = (completedSnap.state as Record<string, unknown>) ?? {};
      const stopped = hookStopEffect(stopOutcome);
      if (stopped !== undefined) {
        flushPendingTerminal();
        blocked = deniedToolsList(completedRec);
        effects.absorb(usedNamesFromState(completedRec));
        return {
          agentId: target.call.agentId,
          spawnId: target.spawnId,
          ...quotaProp(target),
          output: null,
          error: {
            code: 'stopped_by_hook',
            message: stopped.reason ?? 'stopped by hook',
          },
          ...blockedProp(),
          ...effectsProp(),
          ...capsProp(),
          ...toolUseProp(),
        };
      }
      const blockEffect = hookBlockEffect(stopOutcome);
      if (blockEffect !== undefined) {
        const maxStopAttempts = parent.agent.maxStopAttempts ?? DEFAULT_MAX_STOP_ATTEMPTS;
        const reason = blockEffect.reason || 'blocked by stop hook';
        if (
          attempts < maxStopAttempts &&
          (await resumeChildAfterStopBlock({
            childState,
            snap: completedSnap,
            reason,
            attempt: attempts + 1,
            maxStopAttempts,
          }))
        ) {
          pendingTerminal = undefined;
          childFailure = undefined;
          remoteOutput = undefined;
          attemptOpts = { ...childOpts, input: null };
          continue;
        }
        parent.childJournal?.(
          target.spawnId,
          hookStopExhaustedEvent({
            spawnId: target.spawnId,
            agentId: target.def.id,
            sessionId: childState.sessionId,
            sequence: completedSnap.sequence + 1,
            reason,
            attempts,
            maxStopAttempts,
          }),
        );
      }
      break;
    }
  } catch (err) {
    const providerFailure = isProviderError(err);
    const code = providerFailure ? providerErrorCode(err) : errorCodeOf(err);
    const message = providerFailure ? finalProviderMessage(err) : errorMessageOf(err);
    await readBlocked();
    await stopEvent();
    flushPendingTerminal();
    const error = signal.aborted ? SPAWN_ABORTED_ERROR : { code, message };
    journalTerminalFallback(error);
    return {
      agentId: target.call.agentId,
      spawnId: target.spawnId,
      ...quotaProp(target),
      output: null,
      error,
      ...blockedProp(),
      ...effectsProp(),
      ...capsProp(),
      ...toolUseProp(),
    };
  }
  flushPendingTerminal();
  if (remoteOutput !== undefined) {
    await readBlocked();
    await stopEvent();
    const remoteSnap = await childState.load();
    effects.absorb(usedNamesFromState(remoteSnap?.state as Record<string, unknown> | undefined));
    return {
      agentId: target.call.agentId,
      spawnId: target.spawnId,
      ...quotaProp(target),
      output: remoteOutput.output,
      ...blockedProp(),
      ...effectsProp(),
      ...capsProp(),
      ...toolUseProp(),
    };
  }
  const snap = await childState.load();
  const status = snap?.status ?? 'failed';
  const rec = (snap?.state as Record<string, unknown>) ?? {};
  blocked = deniedToolsList(rec);
  effects.absorb(usedNamesFromState(rec));
  if (status === 'completed') {
    const over = spawnBudgetHit(snap, childBudget, true);
    return {
      agentId: target.call.agentId,
      spawnId: target.spawnId,
      ...quotaProp(target),
      output: childOutputFromState(rec),
      ...(over !== undefined ? { budget: over } : {}),
      usage: usageOf(snap),
      ...blockedProp(),
      ...effectsProp(),
      ...capsProp(),
      ...toolUseProp(),
    };
  }
  if (status === 'needs_input') {
    await stopEvent();
    if (signal.aborted) {
      return {
        agentId: target.call.agentId,
        spawnId: target.spawnId,
        ...quotaProp(target),
        output: null,
        error: SPAWN_ABORTED_ERROR,
        ...blockedProp(),
        ...effectsProp(),
        ...capsProp(),
        ...toolUseProp(),
      };
    }
    const interrupt = snap?.cursor.interrupt;
    if (interrupt && interrupt.source === 'permission') {
      const result = delegatedAskError(target, interrupt);
      journalTerminalFallback(result.error);
      const blockedEntries = [...blocked, ...(result.blocked ?? [])];
      return {
        ...result,
        ...(blockedEntries.length > 0 ? { blocked: blockedEntries } : {}),
        ...effectsProp(),
        ...capsProp(),
        ...toolUseProp(),
      };
    }
    const error: SpawnCallError = {
      code: 'headless_blocked',
      message: `spawn child ended with status ${status}`,
    };
    journalTerminalFallback(error);
    return {
      agentId: target.call.agentId,
      spawnId: target.spawnId,
      ...quotaProp(target),
      output: null,
      error,
      ...blockedProp(),
      ...effectsProp(),
      ...capsProp(),
      ...toolUseProp(),
    };
  }
  await stopEvent();
  if (signal.aborted) {
    return {
      agentId: target.call.agentId,
      spawnId: target.spawnId,
      ...quotaProp(target),
      output: null,
      error: SPAWN_ABORTED_ERROR,
      ...blockedProp(),
      ...effectsProp(),
      ...capsProp(),
      ...toolUseProp(),
    };
  }
  if (status === 'budget_exceeded') {
    const report = composedReportOf(rec);
    const over = spawnBudgetHit(snap, childBudget, report !== undefined);
    return {
      agentId: target.call.agentId,
      spawnId: target.spawnId,
      ...quotaProp(target),
      output: report ?? null,
      error: {
        code: 'budget_exceeded',
        message: `spawn child ended with status ${status}`,
      },
      ...(over !== undefined ? { budget: over } : {}),
      usage: usageOf(snap),
      ...blockedProp(),
      ...effectsProp(),
      ...capsProp(),
      ...toolUseProp(),
    };
  }
  return {
    agentId: target.call.agentId,
    spawnId: target.spawnId,
    ...quotaProp(target),
    output: null,
    error:
      childFailure === undefined
        ? {
            code: status,
            message: `spawn child ended with status ${status} (no failure detail was recorded)`,
          }
        : childFailure,
    ...blockedProp(),
    ...effectsProp(),
    ...capsProp(),
    ...toolUseProp(),
  };
}
interface SpawnWiring {
  backgroundSpawns: BackgroundSpawnRegistry;
  backgroundReport: (input: BackgroundReportInput) => void;
}
function requireSpawnWiring(parent: GraphOpts): SpawnWiring {
  const { backgroundSpawns, backgroundReport } = parent;
  if (backgroundSpawns === undefined || backgroundReport === undefined) {
    throw codedRunError(
      'spawn_unavailable_placed',
      'background delegation requires thread-run report wiring; this run is placed on a fleet worker and cannot spawn children. Move the work to a thread-bound agent run (or ask the user to run this agent in a thread) instead of delegating here.',
    );
  }
  return { backgroundSpawns, backgroundReport };
}
export function prepareSpawn(
  node: SpawnNodeSpec,
  parent: GraphOpts,
  slots: SpawnSlots,
  attempted: string[] = [],
): PreparedSpawn {
  if (parent.headless) {
    throw codedRunError('spawn_in_headless', 'spawn is not allowed in a headless child run');
  }
  requireSpawnWiring(parent);
  const rawCalls = evalExpr(node.calls, slots);
  const calls = parseCalls(rawCalls);
  const { targets, denied } = resolveTargets(
    calls,
    parent.agents,
    parent.agent,
    new Set(attempted),
  );
  for (const target of targets) {
    target.quota = { ...(target.def.budget ?? {}), ...(target.call.budget ?? {}) };
  }
  return { targets, denied };
}
function startBackgroundTarget(
  parent: GraphOpts,
  wiring: SpawnWiring,
  target: SpawnTarget,
  runChild: ChildRunner,
): void {
  const runId = parent.runId ?? '';
  if (wiring.backgroundSpawns.isTracked(runId, target.spawnId)) {
    return;
  }
  const controller = new AbortController();
  const childAborts = parent.childAborts;
  childAborts?.register(target.spawnId, controller);
  const release = (): void => childAborts?.release(target.spawnId);
  const settled = wiring.backgroundSpawns.track({
    runId,
    threadId: parent.state.sessionId,
    spawnId: target.spawnId,
    agentId: target.call.agentId,
    agentName: target.def.name,
    controller,
    run: (signal: AbortSignal) => runOneChild({ parent, target, runChild, signal }),
  });
  void settled
    .then((handle) => {
      release();
      parent.childJournal?.(target.spawnId, {
        eventId: crypto.randomUUID(),
        type: handle.error !== undefined ? 'agent.failed' : 'agent.completed',
        timestamp: Date.now(),
        sessionId: parent.state.sessionId,
        runId: target.spawnId,
        agentId: target.def.id,
        sequence: 0,
        metadata: {
          spawnId: target.spawnId,
          agentId: target.def.id,
          ...(handle.agentName !== undefined ? { agentName: handle.agentName } : {}),
          ...(target.quota?.maxSteps !== undefined ? { quotaSteps: target.quota.maxSteps } : {}),
          ...(handle.error !== undefined
            ? { code: handle.error.code, message: handle.error.message }
            : {}),
        },
      });
      wiring.backgroundReport({
        runId,
        threadId: handle.threadId,
        spawnId: handle.spawnId,
        agentId: handle.agentId,
        parentAgentId: parent.agent.id,
        ...(handle.agentName !== undefined ? { agentName: handle.agentName } : {}),
        ...(handle.output !== undefined ? { output: handle.output } : {}),
        ...(handle.error !== undefined ? { error: handle.error } : {}),
        ...(handle.blocked !== undefined ? { blocked: handle.blocked } : {}),
        ...(handle.budget !== undefined ? { budget: handle.budget } : {}),
        ...(handle.quota !== undefined ? { quota: handle.quota } : {}),
        ...(handle.usage !== undefined ? { usage: handle.usage } : {}),
        ...(handle.effects !== undefined ? { effects: handle.effects } : {}),
        ...(handle.caps !== undefined ? { caps: handle.caps } : {}),
        ...(handle.toolUse !== undefined ? { toolUse: handle.toolUse } : {}),
      });
    })
    .catch(release);
}
export async function executeSpawn(
  prepared: PreparedSpawn,
  parent: GraphOpts,
  runChild: ChildRunner,
): Promise<SpawnNodeOutcome> {
  const wiring = requireSpawnWiring(parent);
  for (const target of prepared.targets) {
    startBackgroundTarget(parent, wiring, target, runChild);
  }
  const runId = parent.runId ?? '';
  const started = wiring.backgroundSpawns
    .list(runId)
    .filter((handle) => prepared.targets.some((t) => t.spawnId === handle.spawnId));
  return { background: started };
}
