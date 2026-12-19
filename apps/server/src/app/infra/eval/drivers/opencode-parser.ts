import type { EvalStreamEvent } from '../../../domain/eval/eval-events.ts';
import {
  type CliTextRedaction,
  classifyCliFailureText,
  redactCliText,
  sanitizeCliErrorText,
  sanitizeCliToolValue,
} from '../cli-text-redaction.ts';
import type { ExternalCliExit } from '../external-cli-driver.ts';
import { isRecord, numberOrNull, sanitizedMessage, stringValue } from './parser-utils.ts';

export interface OpencodeParserState {
  finalText: string;
  lastStepReason: string | null;
  startedTools: Set<string>;
  completedTools: Set<string>;
  toolNames: Map<string, string>;
  redaction: CliTextRedaction;
}
export interface OpencodeTerminalInput {
  exit: ExternalCliExit;
  reason: string | null;
  finalText: string;
  stderr: string;
  redaction?: CliTextRedaction;
}

const OPENCODE_AUTH_MESSAGE =
  'OpenCode authentication required. Run `opencode auth login` and retry.';
const OPENCODE_CONFIG_GUIDANCE = 'Configure a default OpenCode model/provider in OpenCode first';
const OPENCODE_NO_TERMINAL_MESSAGE = 'process exited without a stop step_finish';

function partOf(record: Record<string, unknown>): Record<string, unknown> {
  return isRecord(record.part) ? record.part : record;
}

function exitDescription(exit: ExternalCliExit): string {
  if (exit.code !== null) {
    return `code ${exit.code}`;
  }
  if (exit.signal !== null) {
    return `signal ${exit.signal}`;
  }
  return 'no exit status';
}

export function createOpencodeParserState(redaction: CliTextRedaction = {}): OpencodeParserState {
  return {
    finalText: '',
    lastStepReason: null,
    startedTools: new Set(),
    completedTools: new Set(),
    toolNames: new Map(),
    redaction,
  };
}

export function opencodeAuthRequiredEvent(): EvalStreamEvent {
  return { type: 'run.failed', code: 'runner_auth_required', message: OPENCODE_AUTH_MESSAGE };
}

export function synthesizeOpencodeTerminal(input: OpencodeTerminalInput): EvalStreamEvent {
  const { exit, reason, finalText, stderr } = input;
  const redaction = input.redaction ?? {};
  if (exit.code === 0 && exit.signal === null) {
    if (reason === 'stop') {
      return { type: 'run.completed', finalText };
    }
    return {
      type: 'run.failed',
      code: 'runner_no_terminal',
      message: OPENCODE_NO_TERMINAL_MESSAGE,
    };
  }
  const kind = classifyCliFailureText(stderr, redaction);
  if (kind === 'auth') {
    return opencodeAuthRequiredEvent();
  }
  const detail = sanitizeCliErrorText(stderr, 300, redaction);
  if (kind === 'config') {
    return {
      type: 'run.failed',
      code: 'runner_config_required',
      message:
        detail.length > 0 ? `${detail}. ${OPENCODE_CONFIG_GUIDANCE}` : OPENCODE_CONFIG_GUIDANCE,
    };
  }
  return {
    type: 'run.failed',
    code: 'runner_failed',
    message:
      detail.length > 0
        ? `OpenCode failed: ${detail}`
        : `OpenCode exited with ${exitDescription(exit)}.`,
  };
}

function parseReasoning(
  record: Record<string, unknown>,
  state: OpencodeParserState,
): EvalStreamEvent[] {
  const text = redactCliText(stringValue(partOf(record).text), state.redaction);
  return text.length > 0 ? [{ type: 'reasoning.delta', text }] : [];
}

function parseText(record: Record<string, unknown>, state: OpencodeParserState): EvalStreamEvent[] {
  const text = redactCliText(stringValue(partOf(record).text), state.redaction);
  if (text.length === 0) {
    return [];
  }
  state.finalText += text;
  return [{ type: 'text.delta', text }];
}

function resolveToolName(
  id: string,
  part: Record<string, unknown>,
  state: OpencodeParserState,
): string {
  const name =
    stringValue(part.tool).trim() ||
    state.toolNames.get(id) ||
    stringValue(part.name).trim() ||
    'tool';
  state.toolNames.set(id, name);
  return name;
}

function parseToolUse(
  part: Record<string, unknown>,
  state: OpencodeParserState,
): EvalStreamEvent[] {
  const toolCallId =
    stringValue(part.id) || stringValue(part.callID) || stringValue(part.toolCallId);
  if (toolCallId.length === 0) {
    return [];
  }
  const name = resolveToolName(toolCallId, part, state);
  const toolState = isRecord(part.state) ? part.state : {};
  const status = stringValue(toolState.status);
  const events: EvalStreamEvent[] = [];
  if (!state.startedTools.has(toolCallId)) {
    state.startedTools.add(toolCallId);
    const input = sanitizeCliToolValue(toolState.input, state.redaction);
    events.push({
      type: 'tool.started',
      toolCallId,
      name,
      ...(input === undefined ? {} : { input }),
    });
  }
  if (state.completedTools.has(toolCallId)) {
    return events;
  }
  if (status === 'completed') {
    state.completedTools.add(toolCallId);
    const output = sanitizeCliToolValue(toolState.output, state.redaction);
    events.push({
      type: 'tool.completed',
      toolCallId,
      name,
      ok: true,
      ...(output === undefined ? {} : { output }),
    });
    return events;
  }
  if (status === 'error') {
    state.completedTools.add(toolCallId);
    const error = sanitizedMessage(toolState.error, state.redaction) ?? 'tool failed';
    events.push({ type: 'tool.completed', toolCallId, name, ok: false, error });
  }
  return events;
}

function inclusiveInputTokens(
  input: number | null,
  cacheRead: number | null,
  cacheWrite: number | null,
): number | null {
  if (input === null) {
    return null;
  }
  return input + (cacheRead ?? 0) + (cacheWrite ?? 0);
}

function inclusiveOutputTokens(output: number | null, reasoning: number | null): number | null {
  if (output === null) {
    return null;
  }
  return output + (reasoning ?? 0);
}

function parseStepFinish(
  part: Record<string, unknown>,
  state: OpencodeParserState,
): EvalStreamEvent[] {
  state.lastStepReason = stringValue(part.reason) || null;
  const tokens = isRecord(part.tokens) ? part.tokens : {};
  const cache = isRecord(tokens.cache) ? tokens.cache : {};
  const cacheRead = numberOrNull(cache.read);
  const cacheWrite = numberOrNull(cache.write);
  const reasoning = numberOrNull(tokens.reasoning);
  const cost = numberOrNull(part.cost);
  return [
    {
      type: 'usage',
      // OpenCode reports non-cached input and visible output separately, while Harnesys
      // (like AI SDK and Codex) counts cache tokens inside input and reasoning inside output.
      inputTokens: inclusiveInputTokens(numberOrNull(tokens.input), cacheRead, cacheWrite),
      outputTokens: inclusiveOutputTokens(numberOrNull(tokens.output), reasoning),
      cacheReadTokens: cacheRead,
      cacheWriteTokens: cacheWrite,
      reasoningTokens: reasoning,
      costUsd: cost,
      costBasis: cost === null ? 'unavailable' : 'notional',
    },
  ];
}

export function parseOpencodeLine(line: string, state: OpencodeParserState): EvalStreamEvent[] {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || typeof parsed.type !== 'string') {
    return [];
  }
  switch (parsed.type) {
    case 'reasoning':
      return parseReasoning(parsed, state);
    case 'text':
      return parseText(parsed, state);
    case 'tool_use':
      return parseToolUse(partOf(parsed), state);
    case 'step_finish':
      return parseStepFinish(partOf(parsed), state);
    default:
      return [];
  }
}

export function parseOpencodeJsonl(
  jsonl: string,
  state: OpencodeParserState = createOpencodeParserState(),
): EvalStreamEvent[] {
  const events: EvalStreamEvent[] = [];
  for (const line of jsonl.split('\n')) {
    events.push(...parseOpencodeLine(line, state));
  }
  return events;
}
