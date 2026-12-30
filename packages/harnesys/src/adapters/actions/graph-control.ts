import { sandboxDenyText } from '../../application/tool-permission.ts';
import {
  MAP_INSTRUCTION_MAX_CHARS,
  MAP_ITEM_LIMIT,
  MAP_TOOL,
  WAIT_AWAIT_TIMEOUT_DEFAULT_MS,
  WAIT_DELAY_MS_MAX,
  WAIT_TOOL,
} from '../../constants.ts';
import { codedRunError, WaitInterrupt } from '../../domain/errors.ts';
import type { ProcessJobRegistry } from '../../domain/process-job.ts';
import { parseSignalKey } from '../../domain/signal-key.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';

export { MAP_TOOL, WAIT_TOOL };

interface MapToolInput {
  items: unknown[];
  instruction?: string;
  maxTokensPerItem?: number;
}
function parseMapToolInput(input: unknown): MapToolInput {
  const rec = input as {
    items?: unknown;
    instruction?: unknown;
    maxTokensPerItem?: unknown;
  };
  if (!Array.isArray(rec.items)) {
    throw new Error('items must be an array');
  }
  if (rec.items.length > MAP_ITEM_LIMIT) {
    throw new Error(`items exceed limit ${MAP_ITEM_LIMIT}`);
  }
  if (rec.instruction !== undefined) {
    if (typeof rec.instruction !== 'string' || rec.instruction.trim().length === 0) {
      throw new Error('instruction must be a non-empty string');
    }
    if (rec.instruction.length > MAP_INSTRUCTION_MAX_CHARS) {
      throw new Error(`instruction exceeds limit ${MAP_INSTRUCTION_MAX_CHARS}`);
    }
  }
  if (rec.maxTokensPerItem !== undefined) {
    if (
      typeof rec.maxTokensPerItem !== 'number' ||
      !Number.isInteger(rec.maxTokensPerItem) ||
      rec.maxTokensPerItem < 1
    ) {
      throw new Error('maxTokensPerItem must be an integer >= 1');
    }
  }
  return {
    items: rec.items,
    ...(typeof rec.instruction === 'string' ? { instruction: rec.instruction } : {}),
    ...(typeof rec.maxTokensPerItem === 'number' ? { maxTokensPerItem: rec.maxTokensPerItem } : {}),
  };
}
export const MAP_TOOL_DESCRIPTION =
  "Queue a fan-out over items for the graph control:map node. items is a JSON array (max 32); each item is a self-contained task answerable from its text, because a worker is a text-only model call that sees only its item plus the shared instruction — no thread history, no fan-out goal — and cannot execute tools (a tool call fails that item). Optional instruction is a per-item template with $item/$index that overrides the node default and carries the shared goal/context; optional maxTokensPerItem caps each worker text result. Results return as Map results in context. Requires a control:map node in this agent's graph: without one the call fails with that reason (the fan-out does not run); if the run ends before the node drains, a Map results-dropped note is posted. Prefer this for parallel same-graph work.";

export function mapTool(): ToolDefinition {
  return tool(MAP_TOOL, {
    description: MAP_TOOL_DESCRIPTION,
    group: 'control',
    sideEffect: 'read',
    interactive: true,
    input: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          description:
            'Items to map (strings or objects); each must be a self-contained task answerable from its text.',
          items: {
            description: 'Single self-contained task for one worker: string or object.',
          },
          maxItems: MAP_ITEM_LIMIT,
        },
        instruction: {
          type: 'string',
          description:
            'Per-item instruction template with $item/$index. Overrides the node default.',
          maxLength: MAP_INSTRUCTION_MAX_CHARS,
        },
        maxTokensPerItem: {
          type: 'integer',
          description: 'Per-item text budget in tokens (truncated at maxTokens * 4 chars).',
          minimum: 1,
        },
      },
      required: ['items'],
      additionalProperties: false,
    },
    execute(input, ctx: ToolContext) {
      if (ctx.headless) {
        return sandboxDenyText(MAP_TOOL, 'user input');
      }
      const parsed = parseMapToolInput(input);
      return {
        items: parsed.items,
        count: parsed.items.length,
        ...(parsed.instruction !== undefined ? { instruction: parsed.instruction } : {}),
        ...(parsed.maxTokensPerItem !== undefined
          ? { maxTokensPerItem: parsed.maxTokensPerItem }
          : {}),
      };
    },
  });
}
interface WaitToolInput {
  delayMs: number;
}
interface WaitSignalInput {
  signal: string;
  timeoutMs: number;
}
type WaitResumeCause = 'respond' | 'signal' | 'timer' | 'message';
interface WaitResumeResult {
  resumed: true;
  timedOut: boolean;
  cause: WaitResumeCause;
}
function parseWaitDelay(input: unknown): WaitToolInput {
  const rec = input as { delayMs?: unknown };
  const delayMs = rec.delayMs;
  if (
    typeof delayMs !== 'number' ||
    !Number.isFinite(delayMs) ||
    delayMs < 1 ||
    delayMs > WAIT_DELAY_MS_MAX
  ) {
    throw new Error(`invalid delayMs ${String(delayMs)}`);
  }
  return { delayMs };
}
function parseWaitSignal(input: unknown): WaitSignalInput {
  const rec = input as { signal?: unknown; timeoutMs?: unknown };
  const signal = rec.signal;
  if (typeof signal !== 'string' || signal.trim().length === 0) {
    throw new Error(`invalid signal ${String(signal)}`);
  }
  if (parseSignalKey(signal) === null) {
    throw new Error(`invalid signal ${signal}; expected '<kind>:<id>'`);
  }
  let timeoutMs = WAIT_AWAIT_TIMEOUT_DEFAULT_MS;
  if (rec.timeoutMs !== undefined) {
    if (
      typeof rec.timeoutMs !== 'number' ||
      !Number.isInteger(rec.timeoutMs) ||
      rec.timeoutMs < 1 ||
      rec.timeoutMs > WAIT_DELAY_MS_MAX
    ) {
      throw new Error(`invalid timeoutMs ${String(rec.timeoutMs)}`);
    }
    timeoutMs = rec.timeoutMs;
  }
  return { signal, timeoutMs };
}
function waitResumeCause(raw: unknown): WaitResumeCause {
  if (raw === 'signal') {
    return 'signal';
  }
  if (raw === 'timer') {
    return 'timer';
  }
  if (raw === 'message') {
    return 'message';
  }
  return 'respond';
}
function waitResumeResult(resume: unknown): WaitResumeResult {
  const payload = resume as { timedOut?: unknown; cause?: unknown };
  return {
    resumed: true,
    timedOut: payload.timedOut === true,
    cause: waitResumeCause(payload.cause),
  };
}
export const WAIT_TOOL_DESCRIPTION =
  "Park this run on a timer — never on a subagent or any other background run. DEPRECATED: the signal mode is deprecated; do not use it for new work. To learn when something happens elsewhere (an issue execution settling, a webhook, a schedule, a failed run), end the turn and let an automation event subscription (`automation_create` with config.events) or a background report wake you in a new run. Provide exactly one of delayMs (1 ms–7 d) or legacy signal ('<kind>:<id>', e.g. 'issue:<issueId>', which resumes when the issue's dispatched execution is no longer active); optional timeoutMs bounds a legacy signal wait, default 30 min. Parking on the issue this run is itself dispatched to is rejected: that execution settles only when this run ends, so finish the turn instead. An incoming message in this thread (a subscription fire, a human reply, a background report) preempts a delayMs pause immediately. On wake the result is { resumed: true, timedOut, cause: 'signal' | 'timer' | 'respond' | 'message' }: 'signal' when the awaited signal settled (timedOut false), 'timer' when the delay elapsed or a signal wait expired on timeoutMs (timedOut true), 'message' when a new thread message preempted the pause, 'respond' when a human reply resumed the run. Legitimate uses: a one-time pause, or joining work that must continue in THIS run (a map fan-out result). Never wait for agents_spawn children or background terminal jobs: their completion enters this thread as a message (steering while live, a new run when idle), so end the turn instead of parking. Does not replace ask_user.";

export interface WaitToolOptions {
  jobs?: ProcessJobRegistry;
}

async function backgroundPending(
  ctx: ToolContext,
  jobs: ProcessJobRegistry | undefined,
): Promise<boolean> {
  if (typeof ctx.threadId !== 'string' || ctx.threadId.length === 0) {
    return false;
  }
  if (ctx.runControl !== undefined) {
    const agents = await ctx.runControl.status(ctx.threadId);
    if (agents.some((agent) => agent.status === 'running')) {
      return true;
    }
  }
  if (jobs !== undefined) {
    return jobs
      .list()
      .some((record) => record.threadId === ctx.threadId && record.status === 'running');
  }
  return false;
}

type WaitRequest =
  | { kind: 'signal'; value: WaitSignalInput }
  | { kind: 'delay'; value: WaitToolInput };

function parseWaitRequest(input: unknown): WaitRequest {
  const rec = input as { delayMs?: unknown; signal?: unknown };
  const hasDelay = typeof rec.delayMs === 'number';
  const hasSignal = typeof rec.signal === 'string' && rec.signal.trim().length > 0;
  if (hasDelay === hasSignal) {
    throw new Error('provide exactly one of delayMs or signal');
  }
  return hasSignal
    ? { kind: 'signal', value: parseWaitSignal(input) }
    : { kind: 'delay', value: parseWaitDelay(input) };
}

async function executeWait(input: unknown, ctx: ToolContext, options: WaitToolOptions) {
  if (ctx.resume !== undefined && ctx.resume !== null) {
    return waitResumeResult(ctx.resume);
  }
  if (ctx.headless) {
    return sandboxDenyText(WAIT_TOOL, 'user input');
  }
  const request = parseWaitRequest(input);
  if (await backgroundPending(ctx, options.jobs)) {
    throw codedRunError(
      'poll_loop_denied',
      'poll_loop_denied: background work is still running — do not wait or poll; continue independent work or end your turn; the settle or exit report wakes you.',
    );
  }
  if (request.kind === 'signal') {
    throw new WaitInterrupt({
      wakeKey: request.value.signal,
      fireAt: Date.now() + request.value.timeoutMs,
      onTimeout: 'continue',
    });
  }
  throw new WaitInterrupt({ fireAt: Date.now() + request.value.delayMs });
}

export function wait(options: WaitToolOptions = {}): ToolDefinition {
  return tool(WAIT_TOOL, {
    description: WAIT_TOOL_DESCRIPTION,
    group: 'control',
    sideEffect: 'read',
    interactive: true,
    input: {
      type: 'object',
      properties: {
        delayMs: {
          type: 'integer',
          minimum: 1,
          maximum: WAIT_DELAY_MS_MAX,
          description:
            'Milliseconds to sleep before the run continues. This never awaits a subagent. Mutually exclusive with signal.',
        },
        signal: {
          type: 'string',
          minLength: 1,
          description:
            "DEPRECATED — do not park on signals. Legacy wake key, format '<kind>:<id>' (e.g. 'issue:<issueId>'); use an automation event subscription (`automation_create` with config.events) to wake this thread instead. A spawned child's settle report is not a signal. Mutually exclusive with delayMs.",
        },
        timeoutMs: {
          type: 'integer',
          minimum: 1,
          maximum: WAIT_DELAY_MS_MAX,
          description: 'Signal wait fallback in ms. Default 30 min.',
        },
      },
      additionalProperties: false,
    },
    execute: (input, ctx: ToolContext) => executeWait(input, ctx, options),
  });
}
