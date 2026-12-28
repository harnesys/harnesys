import type { MessageQuote } from '@harnesys/contracts';
import { RUN_STOP_CANCEL_REASON } from '../constants.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { Attachment } from '../domain/attachment.ts';
import { codedRunError } from '../domain/errors.ts';
import { isLiveOnlySessionEvent } from '../domain/live-only-session-events.ts';
import type { CapabilityScope } from '../domain/pack.ts';
import type { HarnessResumeAnswer, HarnessRunHandle, HarnessRunInput } from '../ports/harness.ts';
import type { Logger } from '../ports/logger.ts';
import type { PendingSessionEvent } from '../ports/run-event-store.ts';
import type { SessionEvent } from '../ports/session.ts';
import { runCancelledEvent, runCompletedEvent, runFailedEvent } from './run-engine-events.ts';
import { composeRunEnv } from './run-engine-prepare.ts';
import {
  admit,
  flushJournal,
  flushLive,
  guardedTransition,
  needsImmediateJournalFlush,
  pauseOnAsk,
  type SegmentCtx,
  type SegmentEnv,
} from './run-engine-segment.ts';
import type { RunEngineDeps, RunTargetOpts } from './run-engine-types.ts';

interface HarnessInput {
  text: string;
  attachments?: Attachment[];
  origin?: string;
  quote?: MessageQuote;
}

interface PreparedHarnessRun {
  input: HarnessInput | null;
  resume: HarnessResumeAnswer | null;
}

function scopeOf(opts: RunTargetOpts): CapabilityScope | undefined {
  const raw = opts.scope;
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const rec = raw as Partial<CapabilityScope>;
  if (typeof rec.orgId !== 'string' || rec.orgId.length === 0) {
    return undefined;
  }
  return rec as CapabilityScope;
}

async function prepareHarnessRun(deps: RunEngineDeps, runId: string): Promise<PreparedHarnessRun> {
  const history = await deps.events.tail(runId, 0);
  let firstUser: HarnessInput | null = null;
  let answer: HarnessResumeAnswer | null = null;
  for (const event of history) {
    if (event.type === 'user' && firstUser === null) {
      firstUser = {
        text: event.text,
        ...(event.attachments === undefined ? {} : { attachments: event.attachments }),
        ...(event.origin === undefined ? {} : { origin: event.origin }),
        ...(event.quote === undefined ? {} : { quote: event.quote }),
      };
    }
    if (event.type === 'hitl.answer') {
      answer = {
        askId: event.interruptId,
        ...(event.payload === undefined ? {} : { payload: event.payload }),
        ...(event.rejected === true ? { rejected: true } : {}),
        ...(event.note === undefined ? {} : { note: event.note }),
      };
    }
  }
  return { input: answer === null ? firstUser : null, resume: answer };
}

function harnessInputOf(
  deps: RunEngineDeps,
  opts: RunTargetOpts,
  runId: string,
  prepared: PreparedHarnessRun,
): HarnessRunInput {
  const agent: AgentDefinition = opts.agent;
  const engine = agent.engine;
  if (engine === undefined || engine.kind !== 'harness') {
    throw codedRunError('harness_engine_required', 'agent engine is not a harness');
  }
  if (deps.harness === undefined) {
    throw codedRunError(
      'harness_unavailable',
      `harness runtime is not configured (${engine.driver})`,
    );
  }
  const scope = scopeOf(opts);
  if (scope === undefined) {
    throw codedRunError('harness_scope_missing', 'harness run requires an org-scoped target');
  }
  const threadId = opts.state.sessionId;
  if (prepared.input === null && prepared.resume === null) {
    throw codedRunError('harness_input_missing', 'harness run has no input message');
  }
  const env = composeRunEnv(opts.binDirs, opts.pathDirs, opts.env);
  return {
    orgId: scope.orgId,
    runId,
    threadId,
    agent,
    driver: engine.driver,
    ...(engine.model === undefined ? {} : { model: engine.model }),
    ...(engine.effort === undefined ? {} : { effort: engine.effort }),
    ...(engine.mode === undefined ? {} : { mode: engine.mode }),
    ...(engine.options === undefined ? {} : { options: engine.options }),
    input: prepared.input,
    resume: prepared.resume,
    cwd: opts.paths?.cwd ?? '',
    ...(env === undefined ? {} : { env }),
    ...(opts.permissions === undefined ? {} : { permissions: opts.permissions }),
    ...(opts.paths === undefined ? {} : { paths: opts.paths }),
    persistSession: true,
  };
}

function reasonOf(signal: AbortSignal): string {
  const reason = signal.reason;
  return typeof reason === 'string' && reason.length > 0 ? reason : RUN_STOP_CANCEL_REASON;
}

export async function runHarnessTurn(args: {
  deps: RunEngineDeps;
  opts: RunTargetOpts;
  runId: string;
  signal: AbortSignal;
  env: SegmentEnv;
  logger: Logger;
}): Promise<void> {
  const { deps, opts, runId, signal, env, logger } = args;
  const record = await deps.lifecycle.get(runId);
  if (record === null) {
    throw codedRunError('unknown_run', `run ${runId} not found`);
  }
  const epoch = record.leaseEpoch;
  const prepared = await prepareHarnessRun(deps, runId);
  const input = harnessInputOf(deps, opts, runId, prepared);
  const handle = await deps.harness?.run(input);
  if (handle === undefined) {
    await guardedTransition(env, runId, epoch, {
      from: 'running',
      to: 'failed',
      events: [runFailedEvent('harness runtime is not configured', 'harness_unavailable')],
    });
    return;
  }
  const model = opts.agent.engine?.kind === 'harness' ? (opts.agent.engine.model ?? '') : '';
  await streamHarness({ env, runId, epoch, handle, signal, logger, model });
}

async function streamHarness(args: {
  env: SegmentEnv;
  runId: string;
  epoch: number;
  handle: HarnessRunHandle;
  signal: AbortSignal;
  logger: Logger;
  model: string;
}): Promise<void> {
  const { env, runId, epoch, handle, signal, logger, model } = args;
  const ctx: SegmentCtx = { runId, epoch, pending: [], live: [] };
  let ask: { event: PendingSessionEvent; askId: string } | null = null;
  let text = '';
  let doneText: string | undefined;
  let failure: { message: string; code?: string } | null = null;
  let cancelReason: string | undefined;
  let pendingText = '';
  let pendingReasoning = '';
  let lastFlushAt = Date.now();
  let lastLiveFlushAt = lastFlushAt;
  const persistPendingBlock = (): void => {
    if (pendingText.length === 0 && pendingReasoning.length === 0) {
      return;
    }
    const block = {
      type: 'model.usage',
      usage: { model, promptTokens: 0, generatedTokens: 0 },
      kind: 'chat',
      ...(pendingText.length > 0 ? { text: pendingText } : {}),
      ...(pendingReasoning.length > 0 ? { reasoning: pendingReasoning } : {}),
    } as PendingSessionEvent;
    pendingText = '';
    pendingReasoning = '';
    flushLive(env, ctx);
    ctx.pending.push(admit(env, runId, block));
  };
  const onAbort = (): void => {
    void handle.cancel(reasonOf(signal)).catch((error: unknown) => {
      logger.warn('harness cancel failed', { runId, error });
    });
  };
  if (signal.aborted) {
    onAbort();
  } else {
    signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    for await (const rawEvent of handle.events) {
      let event = rawEvent;
      if (event.type === 'ask') {
        persistPendingBlock();
        ask = { event, askId: event.askId };
        break;
      }
      if (event.type === 'text-delta') {
        text += event.text;
        pendingText += event.text;
      }
      if (event.type === 'reasoning-delta') {
        pendingReasoning += event.text;
      }
      if (event.type === 'model.usage') {
        const hasText = typeof event.text === 'string' && event.text.length > 0;
        const hasReasoning = typeof event.reasoning === 'string' && event.reasoning.length > 0;
        event = {
          ...event,
          ...(!hasText && pendingText.length > 0 ? { text: pendingText } : {}),
          ...(!hasReasoning && pendingReasoning.length > 0 ? { reasoning: pendingReasoning } : {}),
        };
        pendingText = '';
        pendingReasoning = '';
      }
      if (event.type === 'done') {
        doneText = event.text ?? text;
        continue;
      }
      if (event.type === 'run.completed') {
        doneText = event.text ?? text;
        continue;
      }
      if (event.type === 'error') {
        if (event.code === 'cancelled') {
          cancelReason = event.message;
        } else {
          failure = { message: event.message, code: event.code };
        }
        continue;
      }
      if (event.type === 'run.failed') {
        if (signal.aborted) {
          cancelReason = reasonOf(signal);
        } else {
          failure = {
            message: event.message,
            ...(event.code === undefined ? {} : { code: event.code }),
          };
        }
        continue;
      }
      if (event.type === 'run.cancelled') {
        cancelReason = event.reason;
        continue;
      }
      if (isLiveOnlySessionEvent(event as SessionEvent)) {
        ctx.live.push({ ...event, runId } as SessionEvent);
        if (Date.now() - lastLiveFlushAt >= env.liveFlushMs) {
          flushLive(env, ctx);
          lastLiveFlushAt = Date.now();
        }
        continue;
      }
      flushLive(env, ctx);
      ctx.pending.push(admit(env, runId, event));
      if (
        ctx.pending.length >= env.journalBatch ||
        needsImmediateJournalFlush(event as SessionEvent) ||
        Date.now() - lastFlushAt >= env.liveFlushMs
      ) {
        if (!(await flushJournal(env, ctx))) {
          return;
        }
        lastFlushAt = Date.now();
      }
    }
  } catch (error) {
    if (signal.aborted) {
      cancelReason = reasonOf(signal);
    } else {
      failure = { message: error instanceof Error ? error.message : String(error) };
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
  if (ask !== null) {
    await pauseOnAsk(env, ctx, ask.event, ask.askId);
    return;
  }
  persistPendingBlock();
  if (!(await flushJournal(env, ctx))) {
    return;
  }
  if (env.isLeaseLost()) {
    return;
  }
  if (cancelReason !== undefined || signal.aborted) {
    const reason = cancelReason ?? reasonOf(signal);
    await guardedTransition(env, runId, epoch, {
      from: 'running',
      to: 'cancelled',
      stopReason: reason,
      events: [runCancelledEvent(reason)],
    });
    return;
  }
  if (failure !== null) {
    await guardedTransition(env, runId, epoch, {
      from: 'running',
      to: 'failed',
      events: [runFailedEvent(failure.message, failure.code)],
    });
    return;
  }
  await guardedTransition(env, runId, epoch, {
    from: 'running',
    to: 'completed',
    events: [runCompletedEvent(doneText ?? text)],
  });
}
