import type { SandboxPolicy } from '@harnesys/contracts';
import type { ToolOutputSettings } from '../domain/agent-definition.ts';
import type { JsonSchema } from '../domain/json-schema.ts';
import type { PollGuard } from '../domain/poll-guard.ts';
import type { ProcessJobTarget } from '../domain/process-job.ts';
import type { PromptGuidanceId } from '../domain/prompt-guidance.ts';
import type { ToolAskSubject } from '../domain/tool-subject.ts';
import type { FileAccessPolicy } from './file-access.ts';
export const SIDE_EFFECTS = [
  'pure',
  'read',
  'write',
  'destructive',
  'financial',
  'communication',
  'credentialed',
] as const;
export type SideEffect = (typeof SIDE_EFFECTS)[number];
export function isSideEffect(value: unknown): value is SideEffect {
  return (SIDE_EFFECTS as readonly unknown[]).includes(value);
}
export const MUTATING_SIDE_EFFECTS: readonly SideEffect[] = [
  'write',
  'destructive',
  'financial',
  'communication',
];
export interface SpawnEffectEntry {
  tool: string;
  ok: boolean;
  note?: string;
}
export interface SpawnEffectsJournal {
  entries: SpawnEffectEntry[];
  omitted: number;
}
export interface SpawnToolUse {
  total: number;
  used: string[];
  unused: string[];
}
export interface BackgroundToolStatus {
  runId: string;
  threadId: string;
  spawnId: string;
  agentId: string;
  agentName?: string;
  status: 'running' | 'done' | 'failed';
  output?: unknown;
  error?: { code: string; message: string };
  blocked?: Array<{ tool: string; reason: string }>;
  budget?: {
    kind: 'steps' | 'tokens' | 'deadline';
    limit: number;
    used: number;
    closingStep: boolean;
  };
  quota?: {
    maxSteps?: number;
    maxTokens?: number;
    deadlineMs?: number;
  };
  usage?: { steps: number; tokens: number };
  effects?: SpawnEffectsJournal;
  caps?: string[];
  toolUse?: SpawnToolUse;
  tail?: string;
  idleMs?: number;
}
export interface RunToolControl {
  status(threadId: string, spawnId?: string): Promise<BackgroundToolStatus[]>;
  send(
    threadId: string,
    spawnId: string,
    text: string,
  ): Promise<{ ok: true } | { ok: false; error: string }>;
  stop(threadId: string, spawnId: string): Promise<{ ok: true } | { ok: false; error: string }>;
  delegateSpawn?(
    input: DelegateSpawnInput,
  ): Promise<DelegateSpawnResult | { ok: false; error: string }>;
  delegateSend?(
    input: DelegateSendInput,
  ): Promise<DelegateSendResult | { ok: false; error: string }>;
  delegateHistory?(
    input: DelegateHistoryInput,
  ): Promise<DelegateHistoryResult | { ok: false; error: string }>;
  delegateStop?(
    input: DelegateStopInput,
  ): Promise<DelegateStopResult | { ok: false; error: string }>;
  delegateRetry?(
    input: DelegateRetryInput,
  ): Promise<DelegateRetryResult | { ok: false; error: string }>;
}
export interface DelegateSpawnInput {
  threadId: string;
  runId?: string;
  agentId: string;
  targetAgentId: string;
  text: string;
  modeId?: string;
}
export interface DelegateSpawnResult {
  ok: true;
  threadId: string;
  runId: string;
  agentId: string;
  agentName?: string;
}
export interface DelegateSendInput {
  threadId: string;
  runId?: string;
  agentId: string;
  targetThreadId: string;
  text: string;
}
export interface DelegateSendResult {
  ok: true;
  threadId: string;
  runId?: string;
  queued?: boolean;
}
export interface DelegateHistoryInput {
  threadId: string;
  agentId: string;
  targetThreadId: string;
  limit?: number;
}
export interface DelegateHistoryResult {
  ok: true;
  threadId: string;
  agentId: string;
  messages: unknown[];
  total: number;
  hasMore: boolean;
}
export interface DelegateStopInput {
  threadId: string;
  runId?: string;
  agentId: string;
  targetThreadId: string;
}
export interface DelegateStopResult {
  ok: true;
  threadId: string;
  runId: string;
}
export interface DelegateRetryInput {
  threadId: string;
  runId?: string;
  agentId: string;
  targetThreadId: string;
  text: string;
}
export interface DelegateRetryResult {
  ok: true;
  threadId: string;
  runId: string;
  replacedThreadSeq: number;
}
export interface ToolContext {
  cwd: string;
  paths: {
    allow: string[];
    write?: string[];
    threadDir?: string;
  };
  signal?: AbortSignal;
  resume?: unknown;
  headless?: boolean;
  osSandbox?: SandboxPolicy;
  env?: Record<string, string>;
  agentId?: string;
  threadId?: string;
  runId?: string;
  runControl?: RunToolControl;
  process?: ProcessJobTarget;
  fileAccess?: FileAccessPolicy;
  loadedTools?: readonly string[];
  toolOutput?: ToolOutputSettings | null;
  pollGuard?: PollGuard;
}
export type ToolExecute = (input: unknown, ctx: ToolContext) => Promise<unknown> | unknown;
/** Extracts filesystem path arguments from a tool call for file-access and guard checks. */
export type ToolPathExtractor = (input: unknown) => string | string[] | undefined;
export type ToolCallGate =
  | {
      decision: 'allow';
    }
  | {
      decision: 'ask';
      subject?: ToolAskSubject;
    }
  | {
      decision: 'deny';
      reason: string;
    };
export interface ToolGateContext {
  cwd: string;
  paths?: { threadDir?: string };
  fileAccess?: FileAccessPolicy;
  osSandbox?: SandboxPolicy;
}
export const TOOL_EXPOSURES = ['direct', 'deferred'] as const;
export type ToolExposure = (typeof TOOL_EXPOSURES)[number];
export const TOOL_STATES = [
  'available',
  'granted-deferred',
  'denied(override)',
  'mcp-unavailable',
  'owner-disabled',
  'not-granted',
  'permission-denied',
  'runtime-unavailable',
  'misconfigured',
] as const;
export type ToolState = (typeof TOOL_STATES)[number];
export function isToolState(value: unknown): value is ToolState {
  return (TOOL_STATES as readonly unknown[]).includes(value);
}
export type ToolGate = (
  input: unknown,
  ctx: ToolGateContext,
) => ToolCallGate | undefined | Promise<ToolCallGate | undefined>;
export interface ToolDefinition {
  name: string;
  description: string;
  group?: string;
  /** Technical capability metadata used for MCP detection and default gate derivation. */
  operations?: string[];
  /**
   * Per-call operation override for action-merged tools. Static `operations` stays the union of
   * every operation the tool can request so catalogs and default-gate derivation see the full
   * surface; when present, default gates resolve per call with this resolver.
   */
  operationsFor?: (input: unknown) => string[] | undefined;
  input: JsonSchema;
  outputSchema?: JsonSchema;
  execute: ToolExecute;
  sideEffect?: SideEffect;
  /** Per-call side-effect override for action-merged tools; static `sideEffect` is the maximum. */
  sideEffectFor?: (input: unknown) => SideEffect;
  /** Declared retry safety metadata; the harness does not retry failed tool calls on its own. */
  idempotent?: boolean;
  interactive?: boolean;
  exposure?: ToolExposure;
  source?: string;
  revealsTools?: boolean;
  gate?: ToolGate;
  /** Path argument extractors reused by guard rules; omitted means the tool has no path arguments. */
  pathTargets?: readonly ToolPathExtractor[];
  /** Prompt guidance sections injected only while this tool is visible in the model call. */
  guidance?: readonly PromptGuidanceId[];
}
export function toolOperationsFor(def: ToolDefinition, input: unknown): string[] | undefined {
  return def.operationsFor?.(input) ?? def.operations;
}
export function toolSideEffectFor(def: ToolDefinition, input: unknown): SideEffect | undefined {
  return def.sideEffectFor?.(input) ?? def.sideEffect;
}
export interface ToolCatalogEntry {
  name: string;
  description: string;
  group?: string;
}
export interface CustomNodeImpl {
  execute(ctx: unknown): Promise<unknown> | unknown;
}
function strictRootObject(schema: JsonSchema): JsonSchema {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return schema;
  }
  const rec = schema as Record<string, unknown>;
  if (
    rec.type !== 'object' ||
    rec.properties === undefined ||
    rec.additionalProperties !== undefined ||
    rec.oneOf !== undefined ||
    rec.anyOf !== undefined ||
    rec.allOf !== undefined ||
    rec.$ref !== undefined
  ) {
    return schema;
  }
  return { ...schema, additionalProperties: false } as JsonSchema;
}
export function tool(
  name: string,
  spec: {
    description: string;
    group?: string;
    operations?: string[];
    operationsFor?: (input: unknown) => string[] | undefined;
    input: JsonSchema;
    outputSchema?: JsonSchema;
    execute: ToolExecute;
    sideEffect?: SideEffect;
    sideEffectFor?: (input: unknown) => SideEffect;
    idempotent?: boolean;
    interactive?: boolean;
    exposure?: ToolExposure;
    revealsTools?: boolean;
    gate?: ToolGate;
    pathTargets?: readonly ToolPathExtractor[];
    guidance?: readonly PromptGuidanceId[];
  },
): ToolDefinition {
  if (!name || typeof name !== 'string') {
    throw new Error('tool name required');
  }
  if (!spec.description) {
    throw new Error('tool description required');
  }
  return {
    name,
    description: spec.description,
    group: spec.group,
    operations: spec.operations,
    ...(spec.operationsFor === undefined ? {} : { operationsFor: spec.operationsFor }),
    input: strictRootObject(spec.input),
    ...(spec.outputSchema === undefined ? {} : { outputSchema: spec.outputSchema }),
    execute: spec.execute,
    sideEffect: spec.sideEffect,
    ...(spec.sideEffectFor === undefined ? {} : { sideEffectFor: spec.sideEffectFor }),
    ...(spec.idempotent === undefined ? {} : { idempotent: spec.idempotent }),
    interactive: spec.interactive,
    exposure: spec.exposure,
    revealsTools: spec.revealsTools,
    gate: spec.gate,
    ...(spec.pathTargets === undefined ? {} : { pathTargets: spec.pathTargets }),
    ...(spec.guidance === undefined ? {} : { guidance: spec.guidance }),
  };
}
