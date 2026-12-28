import type { HarnessStreamEvent } from 'harnesys';
import { isRecord, numberValue, stringValue } from './protocol.ts';

export function codexUsageEvent(
  params: Record<string, unknown>,
  model: string,
): HarnessStreamEvent | null {
  const tokenUsage = isRecord(params.tokenUsage) ? params.tokenUsage : null;
  if (tokenUsage === null) {
    return null;
  }
  const last = isRecord(tokenUsage.last) ? tokenUsage.last : tokenUsage;
  const promptTokens = numberValue(last.inputTokens) ?? 0;
  const generatedTokens = numberValue(last.outputTokens) ?? 0;
  const reasoningTokens = numberValue(last.reasoningOutputTokens) ?? 0;
  const cacheReadTokens = numberValue(last.cachedInputTokens) ?? 0;
  const cacheWriteTokens = numberValue(last.cacheWriteInputTokens) ?? 0;
  const totalTokens = numberValue(last.totalTokens) ?? promptTokens + generatedTokens;
  return {
    type: 'model.usage',
    usage: {
      model,
      promptTokens,
      generatedTokens,
      totalTokens,
      ...(reasoningTokens > 0 ? { reasoningTokens } : {}),
      ...(cacheReadTokens > 0 ? { cacheReadTokens } : {}),
      ...(cacheWriteTokens > 0 ? { cacheWriteTokens } : {}),
    },
  };
}

export interface CodexItemContext {
  streamedText: Set<string>;
  streamedReasoning: Set<string>;
  requestedTools: Set<string>;
  toolNames: Map<string, string>;
  nextId: () => number;
}

type ToolEvent = Extract<HarnessStreamEvent, { type: 'tool' }>;
type ToolPhase = 'streaming' | 'requested' | 'completed' | 'failed' | 'skipped';

function requestedEvent(
  ctx: CodexItemContext,
  id: string,
  name: string,
  input: unknown,
): ToolEvent[] {
  ctx.toolNames.set(id, name);
  if (ctx.requestedTools.has(id)) {
    return [];
  }
  ctx.requestedTools.add(id);
  return [{ type: 'tool', phase: 'requested', toolCallId: id, name, input }];
}

function finishedPhase(status: string): ToolPhase {
  if (status === 'completed') {
    return 'completed';
  }
  if (status === 'declined' || status === 'interrupted') {
    return 'skipped';
  }
  return 'failed';
}

function commandItemEvents(
  id: string,
  item: Record<string, unknown>,
  started: boolean,
  ctx: CodexItemContext,
): ToolEvent[] {
  const input = { command: item.command, cwd: item.cwd };
  if (started) {
    return requestedEvent(ctx, id, 'shell', input);
  }
  const status = stringValue(item.status) ?? 'completed';
  const phase = finishedPhase(status);
  const exitCode = numberValue(item.exitCode);
  const output = { output: stringValue(item.aggregatedOutput) ?? '', exitCode };
  const failed = phase === 'failed' || phase === 'skipped';
  let message: string | undefined;
  if (phase === 'skipped') {
    message = 'Command declined';
  } else if (phase === 'failed') {
    message =
      exitCode === undefined ? 'Command failed' : `Command failed with exit code ${exitCode}`;
  }
  return [
    {
      type: 'tool',
      phase,
      toolCallId: id,
      name: 'shell',
      input,
      output,
      ...(failed && message !== undefined ? { message } : {}),
    },
  ];
}

function fileChangeItemEvents(
  id: string,
  item: Record<string, unknown>,
  started: boolean,
  ctx: CodexItemContext,
): ToolEvent[] {
  const changes = Array.isArray(item.changes) ? item.changes : [];
  if (started) {
    return requestedEvent(ctx, id, 'apply_patch', { changes });
  }
  const status = stringValue(item.status) ?? 'completed';
  const phase = finishedPhase(status);
  return [
    {
      type: 'tool',
      phase,
      toolCallId: id,
      name: 'apply_patch',
      output: { changes },
      ...(phase === 'failed' ? { message: `File change ${status}` } : {}),
    },
  ];
}

function mcpItemEvents(
  id: string,
  item: Record<string, unknown>,
  started: boolean,
  ctx: CodexItemContext,
): ToolEvent[] {
  const name = `${stringValue(item.server) ?? 'mcp'}.${stringValue(item.tool) ?? 'tool'}`;
  if (started) {
    return requestedEvent(ctx, id, name, item.arguments);
  }
  const status = stringValue(item.status) ?? 'completed';
  const error = isRecord(item.error) ? item.error : null;
  const phase = error !== null || status === 'failed' ? 'failed' : finishedPhase(status);
  const message =
    stringValue(error?.message) ??
    (status === 'declined' ? 'MCP tool call declined' : 'MCP tool call failed');
  return [
    {
      type: 'tool',
      phase,
      toolCallId: id,
      name,
      input: item.arguments,
      output: item.result,
      ...(phase === 'failed' ? { message } : {}),
    },
  ];
}

function dynamicToolItemEvents(
  id: string,
  item: Record<string, unknown>,
  started: boolean,
  ctx: CodexItemContext,
): ToolEvent[] {
  const name = stringValue(item.tool) ?? 'tool';
  if (started) {
    return requestedEvent(ctx, id, name, item.arguments);
  }
  const failed = item.success === false || item.status === 'failed';
  return [
    {
      type: 'tool',
      phase: failed ? 'failed' : 'completed',
      toolCallId: id,
      name,
      input: item.arguments,
      output: item.contentItems,
      ...(failed ? { message: 'Dynamic tool call failed' } : {}),
    },
  ];
}

function webSearchItemEvents(
  id: string,
  item: Record<string, unknown>,
  started: boolean,
  ctx: CodexItemContext,
): ToolEvent[] {
  if (started) {
    return requestedEvent(ctx, id, 'web_search', { query: item.query });
  }
  return [
    {
      type: 'tool',
      phase: 'completed',
      toolCallId: id,
      name: 'web_search',
      input: { query: item.query },
      output: { results: item.results },
    },
  ];
}

function collabItemEvents(
  id: string,
  item: Record<string, unknown>,
  started: boolean,
  ctx: CodexItemContext,
): ToolEvent[] {
  const name = stringValue(item.tool) ?? 'agent';
  if (started) {
    return requestedEvent(ctx, id, name, item.arguments ?? item.prompt);
  }
  const status = stringValue(item.status) ?? 'completed';
  let phase: ToolPhase = 'failed';
  if (status === 'completed') {
    phase = 'completed';
  } else if (status === 'inProgress') {
    phase = 'streaming';
  }
  return [
    {
      type: 'tool',
      phase,
      toolCallId: id,
      name,
      output: item,
      ...(phase === 'failed' ? { message: `Agent tool ${status}` } : {}),
    },
  ];
}

type ItemHandler = (
  id: string,
  item: Record<string, unknown>,
  started: boolean,
  ctx: CodexItemContext,
) => HarnessStreamEvent[];

function agentMessageEvents(
  id: string,
  item: Record<string, unknown>,
  started: boolean,
  ctx: CodexItemContext,
): HarnessStreamEvent[] {
  if (started) {
    return [];
  }
  const text = stringValue(item.text) ?? '';
  if (text.length === 0 || ctx.streamedText.has(id)) {
    return [];
  }
  ctx.streamedText.add(id);
  return [{ type: 'text-delta', text, id }];
}

function reasoningEvents(
  id: string,
  item: Record<string, unknown>,
  started: boolean,
  ctx: CodexItemContext,
): HarnessStreamEvent[] {
  if (started || ctx.streamedReasoning.has(id)) {
    return [];
  }
  const summary = Array.isArray(item.summary) ? item.summary : [];
  const content = Array.isArray(item.content) ? item.content : [];
  const text = [...summary, ...content]
    .filter((part): part is string => typeof part === 'string')
    .join('\n');
  return text.length > 0 ? [{ type: 'reasoning-delta', text, id }] : [];
}

function planItemEvents(
  id: string,
  item: Record<string, unknown>,
  started: boolean,
  ctx: CodexItemContext,
): HarnessStreamEvent[] {
  if (started) {
    return requestedEvent(ctx, id, 'plan', {});
  }
  return [
    {
      type: 'tool',
      phase: 'completed',
      toolCallId: id,
      name: 'plan',
      output: { plan: stringValue(item.text) ?? '' },
    },
  ];
}

const ITEM_HANDLERS: Record<string, ItemHandler> = {
  agentMessage: agentMessageEvents,
  reasoning: reasoningEvents,
  commandExecution: commandItemEvents,
  fileChange: fileChangeItemEvents,
  mcpToolCall: mcpItemEvents,
  dynamicToolCall: dynamicToolItemEvents,
  webSearch: webSearchItemEvents,
  collabAgentToolCall: collabItemEvents,
  plan: planItemEvents,
};

export function codexItemEvents(
  rawItem: unknown,
  started: boolean,
  ctx: CodexItemContext,
): HarnessStreamEvent[] {
  if (!isRecord(rawItem)) {
    return [];
  }
  const item = rawItem;
  const id = stringValue(item.id) ?? `item-${ctx.nextId()}`;
  const type = stringValue(item.type) ?? '';
  const handler = ITEM_HANDLERS[type];
  return handler === undefined ? [] : handler(id, item, started, ctx);
}
