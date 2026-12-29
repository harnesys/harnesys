import { AGENTS_SPAWN_TOOL } from '../../constants.ts';
import {
  type RunToolControl,
  type ToolContext,
  type ToolDefinition,
  tool,
} from '../../ports/tools.ts';

export const AGENTS_DELEGATE_ACTIONS = ['spawn', 'send', 'retry', 'history', 'stop'] as const;
export type AgentsDelegateAction = (typeof AGENTS_DELEGATE_ACTIONS)[number];

const HISTORY_DEFAULT_LIMIT = 20;
const HISTORY_MAX_LIMIT = 100;
const TEXT_MAX_CHARS = 8000;

interface DelegateInput {
  action?: unknown;
  agentId?: unknown;
  text?: unknown;
  threadId?: unknown;
  modeId?: unknown;
  limit?: unknown;
}

function hasDelegateAction(value: unknown): value is AgentsDelegateAction {
  return (
    typeof value === 'string' && (AGENTS_DELEGATE_ACTIONS as readonly unknown[]).includes(value)
  );
}

function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${AGENTS_DELEGATE_ACTIONS.join(', ')}. Use action "spawn" with agentId and text to start another agent in its own child thread, "send" with threadId and text to message that child thread, "retry" with threadId and text to replace its last message and start a run, "history" with threadId to read its transcript, or "stop" with threadId to cancel its active run.`;
}

function nonEmptyString(value: unknown, field: string): string | { error: string } {
  if (typeof value !== 'string' || !value.trim()) {
    return { error: `${field} must be a non-empty string` };
  }
  if (value.length > TEXT_MAX_CHARS) {
    return { error: `${field} exceeds ${TEXT_MAX_CHARS} characters` };
  }
  return value;
}

function unavailable(action: AgentsDelegateAction): string {
  return `${AGENTS_SPAWN_TOOL} action "${action}" is unavailable in this context`;
}

async function executeSpawn(
  ctx: ToolContext,
  control: RunToolControl,
  input: DelegateInput,
): Promise<unknown> {
  if (control.delegateSpawn === undefined) {
    return { error: unavailable('spawn') };
  }
  if (!ctx.threadId || !ctx.agentId) {
    return { error: 'run context is unavailable' };
  }
  const agentId = nonEmptyString(input.agentId, 'agentId');
  if (typeof agentId !== 'string') {
    return agentId;
  }
  const text = nonEmptyString(input.text, 'text');
  if (typeof text !== 'string') {
    return text;
  }
  if (input.modeId !== undefined && (typeof input.modeId !== 'string' || !input.modeId)) {
    return { error: 'modeId must be a non-empty string' };
  }
  return await control.delegateSpawn({
    threadId: ctx.threadId,
    ...(ctx.runId === undefined ? {} : { runId: ctx.runId }),
    agentId: ctx.agentId,
    targetAgentId: agentId,
    text,
    ...(typeof input.modeId === 'string' ? { modeId: input.modeId } : {}),
  });
}

async function executeSend(
  ctx: ToolContext,
  control: RunToolControl,
  input: DelegateInput,
): Promise<unknown> {
  if (control.delegateSend === undefined) {
    return { error: unavailable('send') };
  }
  if (!ctx.threadId || !ctx.agentId) {
    return { error: 'run context is unavailable' };
  }
  const threadId = nonEmptyString(input.threadId, 'threadId');
  if (typeof threadId !== 'string') {
    return threadId;
  }
  const text = nonEmptyString(input.text, 'text');
  if (typeof text !== 'string') {
    return text;
  }
  return await control.delegateSend({
    threadId: ctx.threadId,
    ...(ctx.runId === undefined ? {} : { runId: ctx.runId }),
    agentId: ctx.agentId,
    targetThreadId: threadId,
    text,
  });
}

async function executeHistory(
  ctx: ToolContext,
  control: RunToolControl,
  input: DelegateInput,
): Promise<unknown> {
  if (control.delegateHistory === undefined) {
    return { error: unavailable('history') };
  }
  if (!ctx.threadId || !ctx.agentId) {
    return { error: 'run context is unavailable' };
  }
  const threadId = nonEmptyString(input.threadId, 'threadId');
  if (typeof threadId !== 'string') {
    return threadId;
  }
  let limit = HISTORY_DEFAULT_LIMIT;
  if (input.limit !== undefined) {
    if (
      typeof input.limit !== 'number' ||
      !Number.isInteger(input.limit) ||
      input.limit < 1 ||
      input.limit > HISTORY_MAX_LIMIT
    ) {
      return {
        error: `limit must be an integer between 1 and ${HISTORY_MAX_LIMIT}`,
      };
    }
    limit = input.limit;
  }
  return await control.delegateHistory({
    threadId: ctx.threadId,
    agentId: ctx.agentId,
    targetThreadId: threadId,
    limit,
  });
}

async function executeRetry(
  ctx: ToolContext,
  control: RunToolControl,
  input: DelegateInput,
): Promise<unknown> {
  if (control.delegateRetry === undefined) {
    return { error: unavailable('retry') };
  }
  if (!ctx.threadId || !ctx.agentId) {
    return { error: 'run context is unavailable' };
  }
  const threadId = nonEmptyString(input.threadId, 'threadId');
  if (typeof threadId !== 'string') {
    return threadId;
  }
  const text = nonEmptyString(input.text, 'text');
  if (typeof text !== 'string') {
    return text;
  }
  return await control.delegateRetry({
    threadId: ctx.threadId,
    ...(ctx.runId === undefined ? {} : { runId: ctx.runId }),
    agentId: ctx.agentId,
    targetThreadId: threadId,
    text,
  });
}

async function executeStop(
  ctx: ToolContext,
  control: RunToolControl,
  input: DelegateInput,
): Promise<unknown> {
  if (control.delegateStop === undefined) {
    return { error: unavailable('stop') };
  }
  if (!ctx.threadId || !ctx.agentId) {
    return { error: 'run context is unavailable' };
  }
  const threadId = nonEmptyString(input.threadId, 'threadId');
  if (typeof threadId !== 'string') {
    return threadId;
  }
  return await control.delegateStop({
    threadId: ctx.threadId,
    ...(ctx.runId === undefined ? {} : { runId: ctx.runId }),
    agentId: ctx.agentId,
    targetThreadId: threadId,
  });
}

export function agentsDelegateMetaDescription(): string {
  return (
    'Run another agent in its own child thread (tree of threads): action "spawn" starts agentId with text and returns { ok, threadId, runId, agentId, agentName }; when the child thread goes quiet its result is posted into the calling thread as a steering message that wakes it. ' +
    'action "send" (threadId, text) messages that child thread: idle starts a new run with the full prior conversation, busy steers the active run at the next safe point. ' +
    'action "retry" (threadId, text) replaces the last user message of that child thread with text and starts a fresh run from the truncated history; an active run is stopped first and its pending queued messages are dropped. ' +
    'action "stop" (threadId) cancels the active run in that child thread and drops its pending queued messages; the stopped run reports back as failed/stopped. ' +
    'action "history" (threadId, limit) returns the child thread transcript (briefs, assistant text/reasoning, tool calls/outputs, results) for debugging. Only the spawning thread can send to, retry, stop, or read its child thread. ' +
    'Do not call agents_run for these children: that board lists only in-thread background runs (spawnId); diagnose thread children with history/send/stop and threadId.'
  );
}

export function delegateAgentsTool(): ToolDefinition {
  return tool(AGENTS_SPAWN_TOOL, {
    group: 'agents',
    sideEffect: 'write',
    sideEffectFor: (input) =>
      (input as DelegateInput | undefined)?.action === 'history' ? 'read' : 'write',
    guidance: ['delegation'],
    description:
      'Run another agent in its own child thread and talk to it like a real thread. Each call is a normal thread run, so recovery after restarts, history, retries and workspace behave like any other thread. ' +
      'action "spawn": start agentId (from agents_list) in a new child thread with text as the first brief; returns { ok, threadId, runId, agentId, agentName }. The child runs in the background. When its thread goes quiet, its result is posted into THIS thread as a steering message that wakes you — do not poll or wait; end your turn or do independent work. ' +
      'action "send": send text to a child thread you spawned (threadId from spawn or from a result report). When the child thread is busy the message steers its active run at the next safe point; when idle it starts a new run in the same thread with the full prior conversation. ' +
      'action "retry": replace the last user message of a child thread you spawned (threadId) with text and start a fresh run from the truncated history; if the thread is active its run is stopped and pending queued messages are dropped first. Returns { ok, threadId, runId, replacedThreadSeq }. ' +
      'action "stop": cancel the active run of a child thread you spawned (threadId) and drop its pending queued messages; returns { ok, threadId, runId }. The stopped run settles and reports back like any other run. ' +
      'action "history": read the child thread transcript (user briefs, assistant text/reasoning, tool calls and outputs, results) to debug or inspect its reasoning; limit 1..100 (default 20) returns the newest messages and hasMore. ' +
      'Only the thread that spawned a child thread can send to, retry, stop, or read its history. ' +
      'Do not call agents_run for these children: that board lists only in-thread background runs keyed by spawnId and stays empty for agents_spawn; use history/send/stop with threadId instead.',
    input: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [...AGENTS_DELEGATE_ACTIONS],
          description:
            'spawn = start a new child thread; send = message an existing child thread; retry = replace its last message and restart the run; history = read a child thread transcript; stop = cancel the active run of a child thread.',
        },
        agentId: {
          type: 'string',
          description: 'spawn: target agent id from agents_list.',
        },
        text: {
          type: 'string',
          maxLength: TEXT_MAX_CHARS,
          description:
            'spawn/send/retry: brief, follow-up or replacement message for the child thread.',
        },
        threadId: {
          type: 'string',
          description:
            'send/retry/history/stop: child thread id returned by spawn or its result report.',
        },
        modeId: {
          type: 'string',
          description: 'spawn: optional agent-local mode or org preset id.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: HISTORY_MAX_LIMIT,
          description: `history: newest messages to return, 1..${HISTORY_MAX_LIMIT} (default ${HISTORY_DEFAULT_LIMIT}).`,
        },
      },
      required: ['action'],
    },
    execute: async (raw, ctx) => {
      const input = (raw ?? {}) as DelegateInput;
      const action = input.action;
      if (!hasDelegateAction(action)) {
        return { error: invalidActionError(action) };
      }
      const control = ctx.runControl;
      if (control === undefined) {
        return { error: 'run control is unavailable in this context' };
      }
      if (action === 'spawn') {
        return await executeSpawn(ctx, control, input);
      }
      if (action === 'send') {
        return await executeSend(ctx, control, input);
      }
      if (action === 'stop') {
        return await executeStop(ctx, control, input);
      }
      if (action === 'retry') {
        return await executeRetry(ctx, control, input);
      }
      return await executeHistory(ctx, control, input);
    },
  });
}
