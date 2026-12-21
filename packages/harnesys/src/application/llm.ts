/// <reference path="../prompts/md-text.d.ts" />
import { stat } from 'node:fs/promises';
import { callModel, driverErrorStatus, type StreamChunk } from '../adapters/ai-llm-adapter.ts';
import { mediaDeliveryGates } from '../adapters/ai-llm-provider.ts';
import { usageTokensOf } from '../adapters/ai-llm-quota.ts';
import { EXCLUSION_TTL_USER_TURNS, LLM_CHUNK_EVENTS } from '../constants.ts';
import type { AgentDefinition, AgentModelRef } from '../domain/agent-definition.ts';
import { codedRunError } from '../domain/errors.ts';
import type { FileAccessPolicy } from '../ports/file-access.ts';
import type { ContextFileRunEntry } from '../ports/llm-plan.ts';
import type { ModelGatePorts } from '../ports/model-concurrency.ts';
import type { ModelBinding, ResolvedModel } from '../ports/models.ts';
import type { PathsConfig } from '../ports/paths.ts';
import type { PermissionMap } from '../ports/permissions.ts';
import type { RuntimePromptInfo } from '../ports/runtime-prompt.ts';
import type { SkillRegistry } from '../ports/skills.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import coreConduct from '../prompts/core-conduct.md' with { type: 'text' };
import {
  resolveThreadPath,
  attachmentReaderAsync as threadAttachmentReader,
} from './attachment-reader.ts';
import { environmentLinesOf } from './environment-section.ts';
import { evalExpr, substitutePrompt } from './expr-eval.ts';
import { materializeMessageAttachments } from './fold-attachments.ts';
import { resolveAgentModelRef, stateKeyOf } from './graph-helpers.ts';
import { emitHook, type HookEmitCtx, hookBlockedReason } from './hooks/emit-hook.ts';
import { promptCacheKeyOf } from './llm-cache-key.ts';
import { assembleNotes, type LlmNote } from './llm-notes.ts';
import { buildRequestPlan } from './llm-request-plan.ts';
import {
  parseJsonText,
  type StructuredOutputIssue,
  validateStructuredValue,
} from './llm-schema.ts';
import { effectiveSkillRegistry, type PackRunOutput } from './packs/pack-run.ts';
import { resolvePromptGuidance } from './prompt-guidance.ts';
import { formatSkillsCatalog } from './skills/skills-catalog.ts';
import {
  type HistoryMessage,
  type MediaInsert,
  type MediaMarker,
  materializeToolMedia,
} from './tool-message.ts';
import { formatDeferredSummary, loadedToolsOf, resolveProgressiveTools } from './tools/exposure.ts';
export interface LlmNode {
  type: 'llm:generate';
  prompt: string;
  messages?: string;
  tools?: string[];
  model?: string | AgentModelRef;
  output?: unknown;
}
export interface LlmContext {
  agent: AgentDefinition;
  state: Record<string, unknown>;
  input: unknown;
  output?: unknown;
  modelBinding: ModelBinding;
  toolRegistry: Map<string, ToolDefinition>;
  signal: AbortSignal;
  notes?: LlmNote[];
  notesErrors?: string[];
  packOutputs?: PackRunOutput[];
  skills?: SkillRegistry;
  skillsV2?: boolean;
  skillsPolicy?: 'open' | 'restricted';
  skillsEnabled?: boolean;
  paths?: PathsConfig;
  permissions?: PermissionMap;
  hooks?: HookEmitCtx;
  steps?: number;
  sessionId?: string;
  runId?: string;
  channelNote?: string;
  contextNote?: string;
  contextEntries?: ContextFileRunEntry[];
  runtime?: RuntimePromptInfo;
  fileAccess?: FileAccessPolicy;
  excludedMediaPaths?: Map<string, { reason: string; untilTurn: number }>;
  modelGate?: ModelGatePorts;
  repairMessages?: unknown[];
  onModelActivity?: (event: { phase: 'start' | 'chunk' | 'end'; hasOutput?: boolean }) => void;
}
export function formatRuntimeSection(runtime: RuntimePromptInfo | undefined): string {
  if (!runtime) {
    return '';
  }
  const lines = ['Runtime for this run:'];
  lines.push(`- Machine name: ${runtime.hostName}`);
  lines.push(...environmentLinesOf(runtime));
  lines.push(`- You are working inside \`${runtime.primaryDirectory}\` (${runtime.primaryKind}).`);
  if (runtime.thread) {
    lines.push(
      `- Thread: ${runtime.thread.id} (${runtime.thread.kind}); personal threads (chat, issue) hold exactly one agent, group threads hold members.`,
    );
  }
  lines.push(
    '- Prefer relative paths for files inside the run root; absolute paths only for files outside it. File tools gate access outside the run root with an approval; shell is not path-gated, so never use it to reach a path a file tool would refuse.',
  );
  const workspace = workspaceLinesOf(runtime);
  if (workspace.length > 0) {
    lines.push(...workspace);
  } else {
    lines.push(`- Temporary workspace: ${runtime.threadDir}`);
  }
  if (runtime.sharedSources.length > 0) {
    lines.push('- Shared sources available to this run:');
    for (const source of runtime.sharedSources) {
      const description = source.description ? ` — ${source.description}` : '';
      lines.push(`  - ${source.name} (${source.indexState}): ${source.path}${description}`);
    }
  }
  lines.push(threadFilesLine(runtime));
  lines.push(
    '- File links in user messages are paths relative to the run root when the file is inside it and absolute otherwise (strip the `:line` suffix before tool calls); file reads outside allowed roots request approval.',
  );
  return lines.join('\n');
}

function threadFilesLine(runtime: RuntimePromptInfo): string {
  if (runtime.primaryKind === 'thread') {
    return (
      "- This is this thread's directory: everything in it is yours, except " +
      '`attachments/` and `tool-outputs/` (read-only).'
    );
  }
  return (
    `- Thread files: ${runtime.threadDir} — everything there is yours except ` +
    '`attachments/` and `tool-outputs/` (read-only); address thread files by absolute path. ' +
    'Files outside the run root require approval or access rules for the file tools; shell is not path-gated and must not be used to bypass that boundary.'
  );
}
function workspaceLinesOf(runtime: RuntimePromptInfo): string[] {
  const scratch = `- Scratch: ${runtime.threadDir} (private, temporary — keep only temp files here)`;
  const source = runtime.primarySource;
  if (runtime.primaryKind === 'source' && source) {
    const workspace =
      source.kind === 'git'
        ? `- Workspace: ${runtime.primaryDirectory} — active checkout of "${source.name}" on ${source.branch ?? ''} (shared state; check git status before editing; never run parallel issues here)`
        : `- Workspace: ${runtime.primaryDirectory} — source "${source.name}" (shared folder; changes are immediate)`;
    return [workspace, scratch];
  }
  const worktree = runtime.worktree;
  if (runtime.primaryKind === 'worktree' && worktree) {
    return [
      `- Workspace: ${worktree.path} — git worktree of "${worktree.repository}" @ ${worktree.branch} (isolated; deliver via the branch)`,
      scratch,
    ];
  }
  if (runtime.primaryKind === 'directory') {
    return [
      `- Workspace: ${runtime.primaryDirectory} — directory bound to this thread (shared host state; changes are immediate)`,
      scratch,
    ];
  }
  return [];
}
function formatAvailableToolsSection(
  names: string[],
  registry: Map<string, ToolDefinition>,
): string {
  if (names.length === 0) {
    return '';
  }
  const groups = new Map<string, string[]>();
  for (const name of names) {
    const tool = registry.get(name);
    if (!tool) {
      continue;
    }
    const group = tool.group ?? 'other';
    groups.set(group, [...(groups.get(group) ?? []), name]);
  }
  if (groups.size === 0) {
    return '';
  }
  const lines = ['Capabilities available in this model call:'];
  for (const [group, tools] of groups) {
    lines.push(`- ${group}: ${tools.join(', ')}`);
  }
  lines.push('Use only capabilities listed here or tools exposed by the deferred tool catalog.');
  return lines.join('\n');
}

export { mediaDeliveryGates } from '../adapters/ai-llm-provider.ts';
export interface MediaExclusion {
  reason: string;
  untilTurn: number;
}
function activeExclusions(
  map: Map<string, MediaExclusion> | undefined,
  currentTurn: number,
): Map<string, MediaMarker> {
  const out = new Map<string, MediaMarker>();
  if (!map) {
    return out;
  }
  for (const [locator, entry] of map) {
    if (entry.untilTurn > currentTurn) {
      out.set(locator, { afterToolCallId: '', path: locator, reason: 'excluded' });
    }
  }
  return out;
}
function gateClosedReason(model: ResolvedModel): string {
  return mediaDeliveryGates(model) ? '' : 'model has no image input';
}
function toolStatFn(
  paths: PathsConfig | undefined,
): (locator: string) => Promise<{ size: number }> {
  return async (locator) => {
    const abs = resolveThreadPath(locator, paths);
    try {
      return { size: (await stat(abs)).size };
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        throw toolStatError('file_missing', `File not found: ${abs}`);
      }
      throw toolStatError('read_error', `Failed to stat file: ${abs}`);
    }
  };
}

interface ToolStatError extends Error {
  reason: ToolStatReason;
}

type ToolStatReason = 'file_missing' | 'read_error';

function toolStatError(reason: ToolStatReason, message: string): ToolStatError {
  const error = new Error(message) as ToolStatError;
  error.reason = reason;
  return error;
}
const CAPTION_LOCATOR = /\[image from .* \(call [^\s)]*\) (\S+)\]$/;

export function captionLocatorOf(caption: string): string | null {
  return CAPTION_LOCATOR.exec(caption)?.[1] ?? null;
}

function materializedPathsOf(inserts: MediaInsert[], paths: PathsConfig | undefined): string[] {
  const out: string[] = [];
  for (const insert of inserts) {
    const content = insert.message.content;
    if (!Array.isArray(content)) {
      continue;
    }
    let caption = '';
    for (const part of content as Record<string, unknown>[]) {
      if (part.type === 'text' && typeof part.text === 'string') {
        caption = part.text;
        continue;
      }
      if (part.type === 'file') {
        const locator = captionLocatorOf(caption);
        if (locator) {
          out.push(resolveThreadPath(locator, paths));
        }
      }
    }
  }
  return out;
}
function driverStatusOf(error: unknown): number | undefined {
  const direct = (error as { statusCode?: unknown }).statusCode;
  if (typeof direct === 'number') {
    return direct;
  }
  return driverErrorStatus(error);
}
function contextLengthRejection(error: unknown): boolean {
  const haystack = `${(error as { name?: string }).name ?? ''} ${(error as Error).message ?? ''} ${(error as { code?: string }).code ?? ''}`;
  return /context|token|length|too many/i.test(haystack);
}
export function isContextOverflowError(error: unknown): boolean {
  const status = driverStatusOf(error);
  return (status === 400 || status === 413) && contextLengthRejection(error);
}
export interface LlmResult {
  finishReason: string;
  text?: string;
  reasoning?: string;
  toolCalls?: unknown[];
  structured?: unknown;
  sources?: unknown[];
  files?: unknown[];
  usage?: unknown;
  outputReserved?: boolean;
  structuredRaw?: unknown;
  structuredError?: string;
  structuredIssues?: StructuredOutputIssue[];
}
function ensureMessages(node: LlmNode, state: Record<string, unknown>, input: unknown): void {
  if (!node.messages) {
    return;
  }
  const key = stateKeyOf(node.messages);
  if (!key) {
    return;
  }
  if (state[key] !== undefined) {
    return;
  }
  const inp = input as {
    messages?: unknown;
  };
  state[key] = Array.isArray(inp?.messages) ? [...(inp.messages as unknown[])] : [];
}
function resolveMessages(node: LlmNode, ctx: LlmContext): unknown[] {
  if (!node.messages) {
    return [];
  }
  try {
    const v = evalExpr(node.messages, {
      input: ctx.input,
      state: ctx.state,
      output: ctx.output ?? null,
      resume: null,
    });
    return Array.isArray(v) ? (v as unknown[]) : [];
  } catch {
    return [];
  }
}
export async function* runLlmGenerate(
  node: LlmNode,
  ctx: LlmContext,
): AsyncGenerator<{
  type: string;
  data?: unknown;
}> {
  ensureMessages(node, ctx.state, ctx.input);
  const promptDef = ctx.agent.prompts[node.prompt];
  const agentText = promptDef ? promptDef.instructions : '';
  const slots = {
    input: ctx.input,
    state: ctx.state,
    output: ctx.output ?? null,
    resume: null,
  };
  const prompt = substitutePrompt(agentText, slots);
  const projected = projectCompacted(resolveMessages(node, ctx));
  const registry = ctx.toolRegistry;
  const resolved = node.tools ?? [...registry.keys()];
  const progressive = resolveProgressiveTools(resolved, registry, loadedToolsOf(ctx.state));
  const toolNames = [...progressive.toolNames].sort((a, b) => a.localeCompare(b));
  const runtimeSection = formatRuntimeSection(ctx.runtime);
  const guidance = resolvePromptGuidance(toolNames, registry);
  const toolsSection = formatAvailableToolsSection(toolNames, registry);
  const skillsV2 = ctx.skillsV2 === true;
  const skillsEnabled = ctx.skillsEnabled !== false;
  const openSkills = skillsV2 && ctx.skillsPolicy !== 'restricted';
  const skillsCatalog = skillsV2
    ? { text: '', entries: [] }
    : formatSkillsCatalog(
        ctx.skills
          ? await effectiveSkillRegistry(ctx.agent, ctx.skills, ctx.packOutputs ?? [], {
              openAccess: openSkills,
            }).list()
          : [],
      );
  const skillsSection =
    skillsV2 && skillsEnabled
      ? 'Skills may exist for your task; if unsure, call skills_list before starting.'
      : skillsCatalog.text;
  const coreSection = coreConduct.trim();
  const packInstructions = (ctx.packOutputs ?? [])
    .map((output) => output.instructions)
    .filter((text) => text.length > 0)
    .join('\n\n');
  const outputSchema =
    node.output && typeof node.output === 'object'
      ? (node.output as Record<string, unknown>)
      : undefined;
  const structuredSection = outputSchema
    ? [
        '[structured-output]',
        'Return only a JSON value that matches this JSON Schema. Do not wrap it in prose or markdown fences.',
        JSON.stringify(outputSchema),
      ].join('\n')
    : '';
  const instructions = [
    coreSection,
    prompt,
    packInstructions,
    ctx.contextNote,
    ctx.channelNote,
    skillsSection,
    structuredSection,
    ...guidance.map((entry) => entry.text),
    runtimeSection,
    toolsSection,
  ]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join('\n\n');
  const cacheKey = promptCacheKeyOf({
    agentId: ctx.agent.id,
    provider: ctx.modelBinding.driver,
    model: ctx.modelBinding.name,
    systemPrompt: instructions,
    toolNames,
    toolRegistry: registry,
    ...(outputSchema === undefined ? {} : { outputSchema }),
  });
  const allNotes = ctx.notes ? [...ctx.notes] : [];
  const deferredSummary = skillsV2
    ? ''
    : formatDeferredSummary(progressive.deferredPending, registry);
  if (
    skillsV2 === false &&
    deferredSummary.length > 0 &&
    !(Array.isArray(node.tools) && node.tools.length === 0)
  ) {
    allNotes.push({ tag: 'tools', text: deferredSummary });
  }
  const tailText = allNotes.length > 0 ? assembleNotes(allNotes) : '';
  const reader = threadAttachmentReader({ paths: ctx.paths, fileAccess: ctx.fileAccess });
  const history = await materializeMessageAttachments(projected.messages, reader, ctx.paths?.cwd);
  const currentTurn = projected.messages.filter(
    (message) =>
      !!message &&
      typeof message === 'object' &&
      (message as Record<string, unknown>).role === 'user',
  ).length;
  const exclusions = activeExclusions(ctx.excludedMediaPaths, currentTurn);
  const closedReason = gateClosedReason(ctx.modelBinding.model);
  const withMedia = await materializeToolMedia(
    history as HistoryMessage[],
    toolStatFn(ctx.paths),
    reader,
    {
      ...(closedReason ? { textOnlyReason: closedReason } : {}),
      excluded: exclusions,
      runRoot: ctx.paths?.cwd,
    },
  );
  const inserts = withMedia.inserts;
  const requestMessages = buildRequestMessages(history, projected.prefix, tailText, inserts);
  const callMessages =
    ctx.repairMessages && ctx.repairMessages.length > 0
      ? [...requestMessages, ...ctx.repairMessages]
      : requestMessages;
  const plan = buildRequestPlan({
    coreSection,
    prompt,
    packInstructions,
    contextNote: ctx.contextNote ?? '',
    contextEntries: ctx.contextEntries ?? [],
    channelNote: ctx.channelNote ?? '',
    skillsSection,
    guidance,
    runtimeSection,
    instructions,
    skillEntries: skillsCatalog.entries,
    toolNames,
    toolRegistry: registry,
    notes: allNotes,
    requestMessages: callMessages,
  });
  yield {
    type: 'model.stats',
    data: {
      tools: toolNames.length,
      deferredPending: progressive.deferredPending.length,
      systemChars: instructions.length,
      notesChars: allNotes.reduce((sum, n) => sum + n.text.length, 0),
      notesErrors: ctx.notesErrors ?? [],
      materialized: withMedia.stats.materialized,
      failed: withMedia.stats.failed,
      promptCacheKey: cacheKey.promptCacheKey,
      toolSetDigest: cacheKey.toolSetDigest,
      plan,
    },
  };
  const modelRef = resolveAgentModelRef(node.model, ctx.agent);
  const hookModel = { provider: ctx.modelBinding.driver, model: ctx.modelBinding.name };
  const pre = await emitHook(ctx.hooks, 'PreModelCall', { model: hookModel });
  const preBlocked = hookBlockedReason(pre);
  if (preBlocked !== undefined) {
    throw codedRunError('model_call_blocked', preBlocked);
  }
  const callOptions = (messages: unknown[]) => ({
    binding: ctx.modelBinding,
    prompt: instructions,
    messages,
    toolNames,
    signalOrRegistry: ctx.toolRegistry,
    maybeSignal: ctx.signal,
    outputSchema,
    onModelActivity: ctx.onModelActivity,
    settings: {
      effort: modelRef?.effort,
      generation: {
        ...ctx.agent.generation,
        ...modelRef?.generation,
      },
    },
    sessionId: ctx.sessionId,
    runId: ctx.runId,
    rawRequestDir: ctx.paths?.threadDir,
    rawRequestMode: ctx.agent.observability?.rawRequests ?? 'full',
    rawRequestPlan: plan,
    gate: ctx.modelGate,
  });
  async function* drain(messages: unknown[]): AsyncGenerator<{ type: string; data?: unknown }> {
    const stream = callModel(callOptions(messages));
    for await (const chunk of stream) {
      const type = LLM_CHUNK_EVENTS[chunk.type];
      if (type) {
        yield { type, data: chunk };
      } else if (chunk.type === 'completed') {
        lastChunk = chunk;
      }
    }
  }
  let lastChunk: StreamChunk | undefined;
  const runMessages = callMessages;
  const retriedMessages = [
    ...buildRequestMessages(history, projected.prefix, tailText, []),
    ...(ctx.repairMessages ?? []),
  ];
  try {
    yield* drain(runMessages);
  } catch (error) {
    const status = driverStatusOf(error);
    if (inserts.length === 0 || (status !== 400 && status !== 413)) {
      throw error;
    }
    const mediaRetry = `media_retry_${status}`;
    if (!contextLengthRejection(error) && ctx.excludedMediaPaths) {
      const untilTurn = currentTurn + EXCLUSION_TTL_USER_TURNS;
      for (const locator of materializedPathsOf(inserts, ctx.paths)) {
        ctx.excludedMediaPaths.set(locator, {
          reason: 'provider_rejected_media',
          untilTurn,
        });
      }
    }
    yield {
      type: 'model.stats',
      data: {
        mediaRetry,
        materialized: withMedia.stats.materialized,
        failed: withMedia.stats.failed,
      },
    };
    yield* drain(retriedMessages);
  }
  if (lastChunk && lastChunk.type === 'completed') {
    const res = lastChunk;
    let structured: unknown;
    let outputReserved = false;
    if (res.structured && typeof res.structured === 'object' && res.structured !== null) {
      const s = res.structured as Record<string, unknown>;
      if ('finishReason' in s || 'text' in s || 'toolCalls' in s) {
        outputReserved = true;
      }
      structured = res.structured;
    }
    let structuredRaw = structured;
    if (structuredRaw === undefined && outputSchema && typeof res.text === 'string') {
      const parsed = parseJsonText(res.text);
      if (parsed.ok) {
        structuredRaw = parsed.value;
      }
    }
    let structuredError: string | undefined;
    let structuredIssues: StructuredOutputIssue[] | undefined;
    if (outputSchema) {
      if (structuredRaw === undefined) {
        structuredError = 'model returned no structured output';
        structuredIssues = [
          {
            instancePath: '',
            schemaPath: '#',
            keyword: 'json',
            message: structuredError,
          },
        ];
      } else {
        const validation = validateStructuredValue(outputSchema, structuredRaw);
        if (!validation.ok) {
          structuredError = validation.message ?? 'structured output did not match the schema';
          structuredIssues = validation.issues;
        } else {
          structured = validation.value;
        }
      }
      if (structuredError !== undefined) {
        structured = undefined;
      }
    }
    const out: LlmResult = {
      finishReason: res.finishReason,
      text: res.text,
      reasoning: res.reasoning,
      toolCalls: res.toolCalls as unknown[] | undefined,
      structured,
      sources: res.sources,
      files: res.files,
      usage: res.usage,
      outputReserved,
      ...(structuredRaw !== undefined ? { structuredRaw } : {}),
      ...(structuredError !== undefined ? { structuredError, structuredIssues } : {}),
    };
    if (structured && typeof structured === 'object' && structured !== null) {
      const rec = structured as Record<string, unknown>;
      const extra: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rec)) {
        if (k === 'finishReason' || k === 'text' || k === 'toolCalls') {
          continue;
        }
        extra[k] = v;
      }
      Object.assign(out, extra);
    }
    await emitHook(ctx.hooks, 'PostModelCall', {
      model: hookModel,
      usage: { steps: ctx.steps ?? 0, tokens: usageTokensOf(res.usage) },
    });
    yield { type: 'model.completed', data: out };
  }
}
const SUMMARY_MARKER = '[Conversation summary of earlier messages]';
export function buildRequestMessages(
  history: unknown[],
  summary: string,
  tailText: string,
  inserts: MediaInsert[] = [],
  modeText = '',
): unknown[] {
  const out = [...history];
  const placed: { at: number; message: HistoryMessage }[] = [];
  for (const insert of inserts) {
    let anchorIndex = out.findIndex(
      (message) =>
        !!message &&
        typeof message === 'object' &&
        (message as Record<string, unknown>).role === 'tool' &&
        (message as Record<string, unknown>).toolCallId === insert.afterToolCallId,
    );
    if (anchorIndex === -1) {
      continue;
    }
    let next = out[anchorIndex + 1] as Record<string, unknown> | undefined;
    while (next && next.role === 'tool') {
      anchorIndex += 1;
      next = out[anchorIndex + 1] as Record<string, unknown> | undefined;
    }
    placed.push({ at: anchorIndex + 1, message: insert.message });
  }
  for (let i = placed.length - 1; i >= 0; i--) {
    const entry = placed[i];
    if (entry) {
      out.splice(entry.at, 0, entry.message);
    }
  }
  if (summary.trim().length > 0) {
    out.push({ role: 'user', content: `${SUMMARY_MARKER}\n\n${summary}` });
  }
  if (modeText.length > 0) {
    out.push({ role: 'user', content: modeText });
  }
  if (tailText.length > 0) {
    out.push({ role: 'user', content: tailText });
  }
  return out;
}
export interface CompactedProjection {
  prefix: string;
  messages: unknown[];
}
export function projectCompacted(messages: readonly unknown[]): CompactedProjection {
  let anchorIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as Record<string, unknown> | null | undefined;
    if (m && typeof m === 'object' && m.kind === 'compaction') {
      anchorIndex = i;
      break;
    }
  }
  if (anchorIndex === -1) {
    return { prefix: '', messages: [...messages] };
  }
  const anchor = messages[anchorIndex] as Record<string, unknown>;
  const until = typeof anchor.coveredUntil === 'number' ? anchor.coveredUntil : -1;
  const out: unknown[] = [];
  for (let i = 0; i < messages.length; i++) {
    if (i === anchorIndex || i <= until) {
      continue;
    }
    out.push(messages[i]);
  }
  return { prefix: String(anchor.content ?? ''), messages: out };
}
export function projectedForEstimate(projected: CompactedProjection): unknown[] {
  if (!projected.prefix.trim()) {
    return projected.messages;
  }
  return [{ role: 'system', content: projected.prefix }, ...projected.messages];
}
