import type { SessionEvent } from 'harnesys';
import { closeReasoning, closeText, ensureStarted } from './ag-ui.mapper.finish.ts';
import { type MapperState, nextId, type ToolkitState } from './ag-ui.mapper.state.ts';
import type { AgUiEvent } from './ag-ui.types.ts';

export type ToolEvent = Extract<SessionEvent, { type: 'tool' }>;

export function jsonText(value: unknown): string {
  if (value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function ensureToolStarted(state: MapperState, event: ToolEvent, out: AgUiEvent[]): ToolkitState {
  let tool = state.tools.get(event.toolCallId);
  if (tool === undefined) {
    tool = {
      id: event.toolCallId,
      name: event.name.length > 0 ? event.name : 'tool',
      started: false,
      closed: false,
      args: '',
      resultSent: false,
    };
    state.tools.set(event.toolCallId, tool);
    state.toolOrder.push(event.toolCallId);
  }
  if (event.name.length > 0 && tool.name === 'tool') {
    tool.name = event.name;
  }
  if (!tool.started) {
    ensureStarted(state, out);
    closeText(state, out);
    closeReasoning(state, out);
    out.push({ type: 'TOOL_CALL_START', toolCallId: tool.id, toolCallName: tool.name });
    tool.started = true;
  }
  return tool;
}

function emitToolArgs(tool: ToolkitState, delta: string, out: AgUiEvent[]): void {
  if (delta.length === 0) {
    return;
  }
  tool.args += delta;
  out.push({ type: 'TOOL_CALL_ARGS', toolCallId: tool.id, delta });
}

function closeTool(tool: ToolkitState, out: AgUiEvent[]): void {
  if (tool.closed) {
    return;
  }
  out.push({ type: 'TOOL_CALL_END', toolCallId: tool.id });
  tool.closed = true;
}

function argsDeltaForRequested(tool: ToolkitState, input: unknown): string {
  const serialized = jsonText(input);
  if (serialized.length === 0) {
    return '';
  }
  if (tool.args.length === 0) {
    return serialized;
  }
  if (serialized.startsWith(tool.args)) {
    return serialized.slice(tool.args.length);
  }
  return '';
}

function onToolStreaming(
  state: MapperState,
  event: ToolEvent,
  tool: ToolkitState,
  out: AgUiEvent[],
): void {
  const delta = typeof event.delta === 'string' && event.delta.length > 0 ? event.delta : '';
  const fallback = delta.length === 0 && tool.args.length === 0 ? jsonText(event.input) : '';
  const text = delta.length > 0 ? delta : fallback;
  if (text.length > 0) {
    ensureStarted(state, out);
    emitToolArgs(tool, text, out);
  }
}

function onToolRequested(
  state: MapperState,
  event: ToolEvent,
  tool: ToolkitState,
  out: AgUiEvent[],
): void {
  const delta = argsDeltaForRequested(tool, event.input);
  if (delta.length > 0) {
    ensureStarted(state, out);
    emitToolArgs(tool, delta, out);
  }
  closeTool(tool, out);
}

function toolResultContent(event: ToolEvent): string {
  const output = event.output === undefined ? '' : jsonText(event.output);
  if (event.phase === 'failed') {
    return event.message ?? output;
  }
  return output || (event.message ?? '');
}

function onToolResult(
  state: MapperState,
  event: ToolEvent,
  tool: ToolkitState,
  out: AgUiEvent[],
): void {
  if (!tool.closed) {
    const delta = argsDeltaForRequested(tool, event.input);
    if (delta.length > 0) {
      emitToolArgs(tool, delta, out);
    }
    closeTool(tool, out);
  }
  if (tool.resultSent) {
    return;
  }
  out.push({
    type: 'TOOL_CALL_RESULT',
    messageId: nextId(state, 'tool'),
    toolCallId: tool.id,
    content: toolResultContent(event),
  });
  tool.resultSent = true;
}

export function onTool(state: MapperState, event: ToolEvent, out: AgUiEvent[]): void {
  const tool = ensureToolStarted(state, event, out);
  if (event.phase === 'streaming') {
    onToolStreaming(state, event, tool, out);
    return;
  }
  if (event.phase === 'requested') {
    onToolRequested(state, event, tool, out);
    return;
  }
  onToolResult(state, event, tool, out);
}
