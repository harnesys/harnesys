import { streamText } from 'ai';
import type { AgentGenerationSettings } from '../domain/agent-definition.ts';
import type { StructuredOutputMechanism } from '../domain/driver-capabilities.ts';
import { STRUCTURED_OUTPUT_TOOL_NAME, type StreamChunk } from './ai-llm-chunks.ts';
import { completedChunk, persistCallRawRequest } from './ai-llm-complete.ts';
import type { QuotaLease } from './ai-llm-quota.ts';
import { acquireLease, usageTokensOf } from './ai-llm-quota.ts';
import { abortableSleep, driverErrorStatus } from './ai-llm-retry.ts';
import {
  type BuiltStreamConfig,
  buildStreamConfig,
  type CallContext,
  type CallModelOptions,
  initialStructuredMode,
  isStructuredFormatError,
  nextStructuredMode,
  resolveCallContext,
  streamErrorChunk,
  testDriverChunks,
} from './ai-llm-stream-config.ts';
import {
  consumeParts,
  emptyStreamState,
  type PartContext,
  type StreamState,
} from './ai-llm-stream-parts.ts';

export type { CallModelResult, StreamChunk } from './ai-llm-chunks.ts';
export type { CallModelOptions, CallModelSettings } from './ai-llm-stream-config.ts';
export { abortableSleep, driverErrorStatus };

function structuredSourceOf(
  outputSchema: Record<string, unknown> | undefined,
  streamConfig: Record<string, unknown>,
): 'none' | 'output' | 'tool' {
  if (outputSchema === undefined) {
    return 'none';
  }
  return streamConfig.output !== undefined ? 'output' : 'tool';
}

function isOutputChunk(chunk: StreamChunk): boolean {
  return (
    chunk.type === 'delta' ||
    chunk.type === 'reasoning-delta' ||
    chunk.type === 'tool-call' ||
    chunk.type === 'tool-input-start' ||
    chunk.type === 'tool-input-delta'
  );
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

interface StreamAttemptInput {
  options: CallModelOptions;
  context: CallContext;
  built: BuiltStreamConfig;
  state: StreamState;
  idleMs: number;
  internal: AbortController;
  driver: string;
}

type CompletedStreamChunk = Extract<StreamChunk, { type: 'completed' }>;

async function* runStreamAttempt(
  input: StreamAttemptInput,
): AsyncGenerator<StreamChunk, CompletedStreamChunk> {
  const { options, context, built, state, idleMs, internal, driver } = input;
  built.config.abortSignal = internal.signal;
  options.onModelActivity?.({ phase: 'start' });
  const result = (await streamText(built.config as never)) as never;
  const parts = (result as { stream: AsyncIterable<Record<string, unknown>> }).stream;
  const partContext: PartContext = {
    registry: context.registry,
    state,
    ...(options.outputSchema ? { structuredToolName: STRUCTURED_OUTPUT_TOOL_NAME } : {}),
  };
  for await (const chunk of consumeParts(idleGuard(parts, idleMs, internal), partContext)) {
    options.onModelActivity?.({
      phase: 'chunk',
      hasOutput: isOutputChunk(chunk),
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
    structuredSourceOf(options.outputSchema, built.config),
  );
  options.onModelActivity?.({ phase: 'end' });
  return completion;
}

interface RetryState {
  structuredMode: StructuredOutputMechanism | undefined;
  built: BuiltStreamConfig;
  state: StreamState;
  alreadyReplayed: boolean;
  attempt: number;
}

async function* handleStreamFailure(
  err: unknown,
  context: CallContext,
  options: CallModelOptions,
  current: RetryState,
  attemptLimit: number | undefined,
): AsyncGenerator<StreamChunk, RetryState> {
  if (isStructuredFormatError(err)) {
    const nextMode = nextStructuredMode(current.structuredMode, options, context);
    if (nextMode !== undefined) {
      return {
        structuredMode: nextMode,
        built: buildStreamConfig(options, context, nextMode),
        state: emptyStreamState(),
        alreadyReplayed: current.alreadyReplayed,
        attempt: current.attempt - 1,
      };
    }
  }
  const retry = streamErrorChunk(err, context, current.state, current.attempt, {
    alreadyReplayed: current.alreadyReplayed,
    attemptLimit,
  });
  yield retry.chunk;
  await abortableSleep(retry.waitMs, context.signal);
  return {
    structuredMode: current.structuredMode,
    built: current.built,
    state: emptyStreamState(),
    alreadyReplayed: current.alreadyReplayed || retry.replay,
    attempt: current.attempt,
  };
}

export async function* callModel(options: CallModelOptions): AsyncGenerator<StreamChunk> {
  const context = resolveCallContext(options);
  if (context.signal?.aborted) {
    return;
  }
  const driver = options.binding.driver as string;
  if (driver === 'test' || options.binding.name === 'test') {
    for (const chunk of testDriverChunks(context.names)) {
      yield chunk;
    }
    return;
  }
  let structuredMode = initialStructuredMode(options, context);
  let built = buildStreamConfig(options, context, structuredMode);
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
      if (context.signal?.aborted) {
        return;
      }
      internal = new AbortController();
      try {
        const completion = yield* runStreamAttempt({
          options,
          context,
          built,
          state,
          idleMs,
          internal,
          driver,
        });
        completedUsage = usageTokensOf(completion.usage);
        yield completion;
        return;
      } catch (err) {
        options.onModelActivity?.({ phase: 'end' });
        const next: RetryState = yield* handleStreamFailure(
          err,
          context,
          options,
          { structuredMode, built, state, alreadyReplayed, attempt },
          attemptLimit,
        );
        structuredMode = next.structuredMode;
        built = next.built;
        state = next.state;
        alreadyReplayed = next.alreadyReplayed;
        attempt = next.attempt;
      }
    }
  } finally {
    context.signal?.removeEventListener('abort', onOuterAbort);
    await lease.settle(completedUsage);
  }
}
