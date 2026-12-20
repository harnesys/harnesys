import { jsonSchema, Output, streamText, tool } from 'ai';
import type { RequestPlan } from '../application/llm-request-plan.ts';
import type { AgentGenerationSettings, RawRequestMode } from '../domain/agent-definition.ts';
import {
  structuredOutputFallbackChain,
  type StructuredOutputMechanism,
} from '../domain/driver-capabilities.ts';
import type { ModelGatePorts } from '../ports/model-concurrency.ts';
import type { ModelBinding } from '../ports/models.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { cacheBreakpointDrivers, withCacheBreakpoints } from './ai-llm-cache.ts';
import {
  STRUCTURED_OUTPUT_TOOL_NAME,
  type StreamChunk,
  toAiTools,
} from './ai-llm-chunks.ts';
import { completedChunk, persistCallRawRequest } from './ai-llm-complete.ts';
import { toModelMessages } from './ai-llm-messages.ts';
import {
  hoistEmbeddedSchemaDefs,
  type NormalizeReport,
  normalizeToolSequence,
} from './ai-llm-normalize.ts';
import { buildProvider, effortStreamOptions } from './ai-llm-provider.ts';
import { acquireLease, type QuotaLease, usageTokensOf } from './ai-llm-quota.ts';
import { abortableSleep, driverErrorStatus, retryChunk, retryPlan } from './ai-llm-retry.ts';
import {
  consumeParts,
  emptyStreamState,
  type PartContext,
  type StreamState,
} from './ai-llm-stream-parts.ts';

export type { CallModelResult, StreamChunk } from './ai-llm-chunks.ts';
export { abortableSleep, driverErrorStatus } from './ai-llm-retry.ts';
export interface CallModelSettings {
  effort?: string;
  generation?: AgentGenerationSettings;
}
export interface CallModelOptions {
  runId?: string;
  binding: ModelBinding;
  prompt: string;
  messages: unknown[];
  toolNames: string[] | Map<string, ToolDefinition>;
  signalOrRegistry: AbortSignal | Map<string, ToolDefinition> | undefined;
  maybeSignal?: AbortSignal;
  outputSchema?: Record<string, unknown>;
  structuredMode?: StructuredOutputMechanism;
  onModelActivity?: (event: {
    phase: 'start' | 'chunk' | 'end';
    hasOutput?: boolean;
  }) => void;
  settings?: CallModelSettings;
  sessionId?: string;
  rawRequestDir?: string;
  rawRequestMode?: RawRequestMode;
  rawRequestPlan?: RequestPlan;
  gate?: ModelGatePorts;
}
function positiveModelNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}
interface SamplingCaps {
  frequencyPenalty: boolean;
  presencePenalty: boolean;
  seed: boolean;
  thinkingDisablesSampling: boolean;
}
const DEFAULT_SAMPLING_CAPS: SamplingCaps = {
  frequencyPenalty: true,
  presencePenalty: true,
  seed: true,
  thinkingDisablesSampling: false,
};
const ALIBABA_SAMPLING_CAPS: SamplingCaps = {
  frequencyPenalty: false,
  presencePenalty: true,
  seed: true,
  thinkingDisablesSampling: false,
};
const DRIVER_SAMPLING_CAPS: Record<string, SamplingCaps> = {
  deepseek: {
    frequencyPenalty: false,
    presencePenalty: false,
    seed: false,
    thinkingDisablesSampling: true,
  },
  alibaba: ALIBABA_SAMPLING_CAPS,
  qwen: ALIBABA_SAMPLING_CAPS,
};
const LEGACY_DEEPSEEK_MODEL = /(^|[/.])deepseek-(?:chat|reasoner|v[1-3](?:\.\d+)?)(?=[-/:.]|$)/;
function samplingCapsOf(driver: string): SamplingCaps {
  return DRIVER_SAMPLING_CAPS[driver] ?? DEFAULT_SAMPLING_CAPS;
}
function deepseekThinkingEnabled(binding: ModelBinding, effort: string | undefined): boolean {
  return effort !== 'none' && !LEGACY_DEEPSEEK_MODEL.test(binding.model.name);
}
interface GenerationContext {
  binding: ModelBinding;
  effort?: string;
  modelMaxOutputTokens?: number;
}
function applyGeneration(
  streamConfig: Record<string, unknown>,
  generation: AgentGenerationSettings | undefined,
  context: GenerationContext,
): void {
  streamConfig.maxOutputTokens = generation?.maxTokens ?? context.modelMaxOutputTokens;
  if (!generation) {
    return;
  }
  const caps = samplingCapsOf(context.binding.driver as string);
  const thinkingEnabled =
    caps.thinkingDisablesSampling && deepseekThinkingEnabled(context.binding, context.effort);
  if (!thinkingEnabled && generation.temperature !== undefined) {
    streamConfig.temperature = generation.temperature;
  }
  if (!thinkingEnabled && generation.topP !== undefined) {
    streamConfig.topP = generation.topP;
  }
  if (caps.frequencyPenalty && generation.frequencyPenalty !== undefined) {
    streamConfig.frequencyPenalty = generation.frequencyPenalty;
  }
  if (caps.presencePenalty && generation.presencePenalty !== undefined) {
    streamConfig.presencePenalty = generation.presencePenalty;
  }
  if (caps.seed && generation.seed !== undefined) {
    streamConfig.seed = generation.seed;
  }
}
interface CallContext {
  names: string[];
  registry: Map<string, ToolDefinition> | undefined;
  signal: AbortSignal | undefined;
}
function resolveCallContext(options: CallModelOptions): CallContext {
  let names: string[] = [];
  let registry: Map<string, ToolDefinition> | undefined;
  let signal: AbortSignal | undefined;
  if (Array.isArray(options.toolNames)) {
    names = options.toolNames;
  } else if (options.toolNames instanceof Map) {
    registry = options.toolNames;
  }
  if (options.signalOrRegistry instanceof Map) {
    registry = options.signalOrRegistry;
    signal = options.maybeSignal;
  } else if (options.signalOrRegistry) {
    signal = options.signalOrRegistry;
    if (options.maybeSignal instanceof Map) {
      registry = options.maybeSignal;
    }
  }
  return { names, registry, signal };
}
function testDriverChunks(names: string[]): StreamChunk[] {
  if (names.length > 0) {
    return [
      {
        type: 'completed',
        finishReason: 'tool-calls',
        text: '',
        toolCalls: names.map((name, i) => ({
          name,
          args: { msg: 'hello' },
          id: `tc-${i}`,
        })),
      },
    ];
  }
  return [{ type: 'completed', finishReason: 'stop', text: 'hello' }];
}
function applyStructuredOutput(
  streamConfig: Record<string, unknown>,
  options: CallModelOptions,
  aiTools: Record<string, unknown> | undefined,
  mode: StructuredOutputMechanism | undefined,
): void {
  const schema = options.outputSchema;
  if (!schema || mode === undefined) {
    return;
  }
  const hoisted = hoistEmbeddedSchemaDefs(schema) as never;
  if (mode === 'json-schema') {
    streamConfig.output = Output.object({ schema: jsonSchema(hoisted) });
    return;
  }
  if (mode === 'tool-call') {
    if (aiTools === undefined) {
      const structured = tool({
        description: 'Return the final structured result that matches the required JSON Schema.',
        inputSchema: jsonSchema(hoisted),
      });
      streamConfig.tools = { [STRUCTURED_OUTPUT_TOOL_NAME]: structured } as never;
      streamConfig.toolChoice = {
        type: 'tool',
        toolName: STRUCTURED_OUTPUT_TOOL_NAME,
      };
      return;
    }
    // A forced structured tool would pre-empt the regular tool loop; JSON mode is the
    // safe fallback when tools are present.
  }
  streamConfig.output = Output.json({});
}
function buildStreamConfig(
  options: CallModelOptions,
  context: CallContext,
  structuredMode?: StructuredOutputMechanism,
): {
  config: Record<string, unknown>;
  normalization?: NormalizeReport;
  structuredMode?: StructuredOutputMechanism;
} {
  const driver = options.binding.driver as string;
  const provider = buildProvider(options.binding, options.sessionId);
  const model = provider(options.binding.model.name) as never;
  const aiTools = toAiTools(context.names, context.registry);
  const converted = toModelMessages(options.messages).filter((message) => {
    const role = (message as Record<string, unknown>).role;
    return role !== 'system';
  });
  const { messages: ms, report } = normalizeToolSequence(converted as never[]);
  const instructions = options.prompt.trim() ? options.prompt : undefined;
  const scoped = cacheBreakpointDrivers.has(driver) ? withCacheBreakpoints(ms) : ms;
  const streamConfig: Record<string, unknown> = {
    model,
    instructions,
    messages: scoped.length > 0 ? scoped : undefined,
    prompt: scoped.length === 0 && instructions ? instructions : undefined,
    tools: aiTools as never,
    abortSignal: context.signal,
    maxRetries: 0,
    include: { requestBody: true },
  };
  const effortOptions = effortStreamOptions(options.binding, options.settings?.effort);
  if (effortOptions.reasoning !== undefined) {
    streamConfig.reasoning = effortOptions.reasoning;
  }
  if (effortOptions.providerOptions !== undefined) {
    streamConfig.providerOptions = effortOptions.providerOptions;
  }
  applyGeneration(streamConfig, options.settings?.generation, {
    binding: options.binding,
    effort: options.settings?.effort,
    modelMaxOutputTokens: positiveModelNumber(
      options.binding.model.top_provider?.max_completion_tokens,
    ),
  });
  if (options.outputSchema && structuredMode !== undefined) {
    applyStructuredOutput(streamConfig, options, aiTools, structuredMode);
  }
  return { config: streamConfig, normalization: report, structuredMode };
}
function initialStructuredMode(
  options: CallModelOptions,
  context: CallContext,
): StructuredOutputMechanism | undefined {
  if (!options.outputSchema) {
    return undefined;
  }
  const chain = structuredOutputFallbackChain(
    options.binding.driver as string,
    options.structuredMode,
  );
  const preferred = chain[0];
  if (preferred === 'tool-call' && context.names.length > 0) {
    return 'json';
  }
  return preferred;
}
function nextStructuredMode(
  current: StructuredOutputMechanism | undefined,
  options: CallModelOptions,
  context: CallContext,
): StructuredOutputMechanism | undefined {
  if (current === undefined || !options.outputSchema) {
    return undefined;
  }
  const chain = structuredOutputFallbackChain(options.binding.driver as string, current);
  const next = chain[1];
  if (next === undefined) {
    return undefined;
  }
  if (next === 'tool-call' && context.names.length > 0) {
    return 'json';
  }
  return next;
}
function isStructuredFormatError(err: unknown): boolean {
  const message =
    err instanceof Error
      ? err.message
      : err && typeof err === 'object'
        ? String((err as { message?: unknown }).message ?? '')
        : String(err);
  return /response_format|json_schema|json schema|structured output|structured_outputs|responseFormat|toolChoice/i.test(
    message,
  );
}
function normalizeDriverStatus(err: unknown): unknown {
  const status = driverErrorStatus(err);
  if (status !== undefined && (err as { statusCode?: unknown }).statusCode === undefined) {
    (err as { statusCode?: number }).statusCode = status;
  }
  return err;
}
interface StreamRetryOptions {
  alreadyReplayed?: boolean;
  attemptLimit?: number;
}
function streamErrorChunk(
  err: unknown,
  context: CallContext,
  state: StreamState,
  attempt: number,
  options: StreamRetryOptions = {},
): { chunk: StreamChunk; waitMs: number; replay: boolean } {
  const normalized = normalizeDriverStatus(err);
  const emitted = state.fullText.length > 0 || state.toolCalls.length > 0;
  const plan = retryPlan(normalized, emitted, context.signal, attempt, options);
  if (plan === undefined) {
    throw normalized;
  }
  return { chunk: retryChunk(normalized, attempt, plan), waitMs: plan.waitMs, replay: plan.replay };
}
const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 300_000;
function streamIdleTimeoutMs(generation: AgentGenerationSettings | undefined): number {
  const value = generation?.streamIdleTimeoutMs;
  return typeof value === 'number' && Number.isFinite(value) && value >= 1_000
    ? value
    : DEFAULT_STREAM_IDLE_TIMEOUT_MS;
}
function streamIdleError(idleMs: number): Error {
  return Object.assign(
    new Error(`stream idle timeout: no data for ${Math.round(idleMs / 1000)}s`),
    { name: 'StreamIdleTimeoutError', statusCode: 504 },
  );
}
async function* idleGuard(
  parts: AsyncIterable<Record<string, unknown>>,
  idleMs: number,
  abort: AbortController,
): AsyncGenerator<Record<string, unknown>> {
  const iterator = parts[Symbol.asyncIterator]();
  while (true) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        abort.abort(streamIdleError(idleMs));
        reject(streamIdleError(idleMs));
      }, idleMs);
    });
    try {
      const next = await Promise.race([iterator.next(), timeout]);
      if (!next || next.done) {
        return;
      }
      yield next.value;
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }
}
export async function* callModel(options: CallModelOptions): AsyncGenerator<StreamChunk> {
  const context = resolveCallContext(options);
  const driver = options.binding.driver as string;
  if (driver === 'test' || options.binding.name === 'test') {
    for (const chunk of testDriverChunks(context.names)) {
      yield chunk;
    }
    return;
  }
  let structuredMode = initialStructuredMode(options, context);
  let built = buildStreamConfig(options, context, structuredMode);
  let streamConfig = built.config;
  const idleMs = streamIdleTimeoutMs(options.settings?.generation);
  const attemptLimit = options.settings?.generation?.providerRetryAttempts;
  let completedUsage: number | undefined;
  const lease: QuotaLease = yield* acquireLease({
    gate: options.gate,
    binding: options.binding,
    generation: options.settings?.generation,
    prompt: options.prompt,
    messages: options.messages,
    signal: context.signal,
  });
  if (lease.aborted) {
    return;
  }
  let state = emptyStreamState();
  let alreadyReplayed = false;
  let internal: AbortController | undefined;
  const onOuterAbort = (): void => {
    internal?.abort(context.signal?.reason);
  };
  context.signal?.addEventListener('abort', onOuterAbort, { once: true });
  try {
    for (let attempt = 0; ; attempt += 1) {
      internal = new AbortController();
      try {
        streamConfig.abortSignal = internal.signal;
        options.onModelActivity?.({ phase: 'start' });
        const result = (await streamText(streamConfig as never)) as never;
        const parts = (result as { stream: AsyncIterable<Record<string, unknown>> }).stream;
        const partContext: PartContext = {
          registry: context.registry,
          state,
          ...(options.outputSchema ? { structuredToolName: STRUCTURED_OUTPUT_TOOL_NAME } : {}),
        };
        for await (const chunk of consumeParts(idleGuard(parts, idleMs, internal), partContext)) {
          options.onModelActivity?.({
            phase: 'chunk',
            hasOutput:
              chunk.type === 'delta' ||
              chunk.type === 'reasoning-delta' ||
              chunk.type === 'tool-call' ||
              chunk.type === 'tool-input-start' ||
              chunk.type === 'tool-input-delta',
          });
          yield chunk;
        }
        await persistCallRawRequest(options, result, driver, context.names, built.normalization);
        if (state.chunkBuffer) {
          yield { type: 'chunk', text: state.chunkBuffer, chunkId: crypto.randomUUID() };
        }
        const completion = await completedChunk(
          result,
          state,
          options.outputSchema === undefined
            ? 'none'
            : streamConfig.output !== undefined
              ? 'output'
              : 'tool',
        );
        options.onModelActivity?.({ phase: 'end' });
        completedUsage = usageTokensOf(completion.usage);
        yield completion;
        return;
      } catch (err) {
        options.onModelActivity?.({ phase: 'end' });
        if (isStructuredFormatError(err)) {
          const nextMode = nextStructuredMode(structuredMode, options, context);
          if (nextMode !== undefined) {
            structuredMode = nextMode;
            built = buildStreamConfig(options, context, structuredMode);
            streamConfig = built.config;
            state = emptyStreamState();
            attempt -= 1;
            continue;
          }
        }
        const retry = streamErrorChunk(err, context, state, attempt, {
          alreadyReplayed,
          attemptLimit,
        });
        if (retry.replay) {
          alreadyReplayed = true;
        }
        state = emptyStreamState();
        yield retry.chunk;
        await abortableSleep(retry.waitMs, context.signal);
      }
    }
  } finally {
    context.signal?.removeEventListener('abort', onOuterAbort);
    await lease.settle(completedUsage);
  }
}
