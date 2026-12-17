import type { EvalStreamEvent } from '../../../domain/eval/eval-events.ts';
import {
  type CliTextRedaction,
  redactCliText,
  sanitizeCliToolValue,
} from '../cli-text-redaction.ts';
import { isRecord, numberOrNull, sanitizedMessage, stringValue } from './parser-utils.ts';

export interface CodexParserState {
  lastAgentMessage: string;
  redaction: CliTextRedaction;
}
export type CodexItemPhase = 'started' | 'updated' | 'completed';

function parseAgentMessage(
  phase: CodexItemPhase,
  item: Record<string, unknown>,
  state: CodexParserState,
): EvalStreamEvent[] {
  if (phase !== 'completed') {
    return [];
  }
  const text = redactCliText(stringValue(item.text), state.redaction);
  state.lastAgentMessage = text;
  return text.length > 0 ? [{ type: 'text.delta', text }] : [];
}

function parseReasoning(
  phase: CodexItemPhase,
  item: Record<string, unknown>,
  state: CodexParserState,
): EvalStreamEvent[] {
  if (phase !== 'completed') {
    return [];
  }
  const text = redactCliText(stringValue(item.text), state.redaction);
  return text.length > 0 ? [{ type: 'reasoning.delta', text }] : [];
}

function parseCommandExecution(
  phase: CodexItemPhase,
  item: Record<string, unknown>,
  state: CodexParserState,
): EvalStreamEvent[] {
  const toolCallId = stringValue(item.id);
  if (toolCallId.length === 0) {
    return [];
  }
  if (phase === 'started') {
    return [
      {
        type: 'tool.started',
        toolCallId,
        name: 'shell',
        input: sanitizeCliToolValue({ command: item.command }, state.redaction),
      },
    ];
  }
  if (phase !== 'completed') {
    return [];
  }
  const status = stringValue(item.status);
  const exitCode = numberOrNull(item.exit_code);
  const ok = status === 'completed' && exitCode === 0;
  let error: string | undefined;
  if (status === 'failed' || status === 'declined') {
    error = exitCode === null ? status : `exit ${exitCode}`;
  }
  return [
    {
      type: 'tool.completed',
      toolCallId,
      name: 'shell',
      ok,
      output: sanitizeCliToolValue(item.aggregated_output, state.redaction),
      ...(error === undefined ? {} : { error }),
    },
  ];
}

function parseFileChange(
  phase: CodexItemPhase,
  item: Record<string, unknown>,
  state: CodexParserState,
): EvalStreamEvent[] {
  const toolCallId = stringValue(item.id);
  if (toolCallId.length === 0) {
    return [];
  }
  if (phase === 'started') {
    return [
      {
        type: 'tool.started',
        toolCallId,
        name: 'file_change',
        input: sanitizeCliToolValue({ changes: item.changes }, state.redaction),
      },
    ];
  }
  if (phase !== 'completed') {
    return [];
  }
  const status = stringValue(item.status);
  const ok = status === 'completed';
  const error = ok ? undefined : status || 'file_change failed';
  return [
    {
      type: 'tool.completed',
      toolCallId,
      name: 'file_change',
      ok,
      ...(error === undefined ? {} : { error }),
    },
  ];
}

function parseMcpToolCall(
  phase: CodexItemPhase,
  item: Record<string, unknown>,
  state: CodexParserState,
): EvalStreamEvent[] {
  const toolCallId = stringValue(item.id);
  if (toolCallId.length === 0) {
    return [];
  }
  const name =
    [stringValue(item.server), stringValue(item.tool)]
      .filter((part) => part.length > 0)
      .join('.') || 'mcp_tool_call';
  if (phase === 'started') {
    const input = sanitizeCliToolValue(item.arguments, state.redaction);
    return [
      {
        type: 'tool.started',
        toolCallId,
        name,
        ...(input === undefined ? {} : { input }),
      },
    ];
  }
  if (phase !== 'completed') {
    return [];
  }
  const status = stringValue(item.status);
  const ok = status === 'completed';
  const error =
    sanitizedMessage(item.error, state.redaction) ?? (ok ? undefined : status || 'mcp tool failed');
  return [
    {
      type: 'tool.completed',
      toolCallId,
      name,
      ok,
      output: sanitizeCliToolValue(item.result, state.redaction),
      ...(error === undefined ? {} : { error }),
    },
  ];
}

function parseWebSearch(
  phase: CodexItemPhase,
  item: Record<string, unknown>,
  state: CodexParserState,
): EvalStreamEvent[] {
  const toolCallId = stringValue(item.call_id) || stringValue(item.id);
  if (toolCallId.length === 0) {
    return [];
  }
  if (phase === 'started') {
    return [
      {
        type: 'tool.started',
        toolCallId,
        name: 'web_search',
        input: sanitizeCliToolValue({ query: item.query }, state.redaction),
      },
    ];
  }
  if (phase === 'completed') {
    return [{ type: 'tool.completed', toolCallId, name: 'web_search', ok: true }];
  }
  return [];
}

function parseErrorItem(
  phase: CodexItemPhase,
  item: Record<string, unknown>,
  state: CodexParserState,
): EvalStreamEvent[] {
  if (phase !== 'completed') {
    return [];
  }
  const message =
    sanitizedMessage(item.message, state.redaction) ??
    sanitizedMessage(item.error, state.redaction) ??
    'Codex reported an error';
  return [{ type: 'run.notice', code: 'runner_warning', message }];
}

function parseTodoList(phase: CodexItemPhase, item: Record<string, unknown>): EvalStreamEvent[] {
  if (phase !== 'completed') {
    return [];
  }
  const count = Array.isArray(item.items) ? item.items.length : 0;
  return [{ type: 'run.notice', code: 'todo_list', message: `Todo list updated (${count} items)` }];
}

function parseGenericTool(
  phase: CodexItemPhase,
  item: Record<string, unknown>,
  state: CodexParserState,
): EvalStreamEvent[] {
  const toolCallId = stringValue(item.id);
  if (toolCallId.length === 0) {
    return [];
  }
  const name =
    stringValue(item.tool).trim() ||
    stringValue(item.name).trim() ||
    stringValue(item.type) ||
    'tool_call';
  if (phase === 'started') {
    const input = sanitizeCliToolValue(
      item.arguments !== undefined ? item.arguments : item.input,
      state.redaction,
    );
    return [
      {
        type: 'tool.started',
        toolCallId,
        name,
        ...(input === undefined ? {} : { input }),
      },
    ];
  }
  if (phase !== 'completed') {
    return [];
  }
  const status = stringValue(item.status);
  const ok =
    status.length === 0 || status === 'completed' || status === 'ok' || status === 'success';
  const error =
    sanitizedMessage(item.error, state.redaction) ?? (ok ? undefined : status || 'tool failed');
  const output = sanitizeCliToolValue(
    item.output !== undefined ? item.output : item.result,
    state.redaction,
  );
  return [
    {
      type: 'tool.completed',
      toolCallId,
      name,
      ok,
      ...(output === undefined ? {} : { output }),
      ...(error === undefined ? {} : { error }),
    },
  ];
}

export function parseCodexItemEvent(
  phase: CodexItemPhase,
  rawItem: unknown,
  state: CodexParserState,
): EvalStreamEvent[] {
  if (!isRecord(rawItem) || typeof rawItem.type !== 'string') {
    return [];
  }
  switch (rawItem.type) {
    case 'agent_message':
      return parseAgentMessage(phase, rawItem, state);
    case 'reasoning':
      return parseReasoning(phase, rawItem, state);
    case 'command_execution':
      return parseCommandExecution(phase, rawItem, state);
    case 'file_change':
      return parseFileChange(phase, rawItem, state);
    case 'mcp_tool_call':
      return parseMcpToolCall(phase, rawItem, state);
    case 'web_search':
      return parseWebSearch(phase, rawItem, state);
    case 'error':
      return parseErrorItem(phase, rawItem, state);
    case 'todo_list':
      return parseTodoList(phase, rawItem);
    case 'collab_tool_call':
    case 'tool_call':
      return parseGenericTool(phase, rawItem, state);
    default:
      return [];
  }
}
