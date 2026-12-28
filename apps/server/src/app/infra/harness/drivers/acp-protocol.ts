import type { HarnessStreamEvent } from 'harnesys';
import type { HarnessSessionInput } from '../driver.ts';
import { containsControlCharacters, isRecord, numberValue, stringValue } from './protocol.ts';

export interface AcpToolState {
  phase: 'requested' | 'streaming' | 'completed' | 'failed';
  lastText: string;
}

const MAX_COMMAND_ITEMS = 32;
const MAX_COMMAND_ITEM_LENGTH = 4096;

function validCommandItem(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_COMMAND_ITEM_LENGTH ||
    containsControlCharacters(value)
  ) {
    return undefined;
  }
  return trimmed;
}

export function commandFromInput(input: HarnessSessionInput, fallback: string[]): string[] {
  const raw = input.options?.command;
  if (Array.isArray(raw) && raw.length > 0 && raw.length <= MAX_COMMAND_ITEMS) {
    const command = raw.map(validCommandItem);
    if (command.every((item): item is string => item !== undefined)) {
      return command;
    }
    return fallback;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (
      trimmed.length > 0 &&
      trimmed.length <= MAX_COMMAND_ITEM_LENGTH * 2 &&
      !containsControlCharacters(trimmed)
    ) {
      const parts = trimmed.split(/\s+/).slice(0, MAX_COMMAND_ITEMS);
      if (parts.length > 0) {
        return parts;
      }
    }
  }
  return fallback;
}

export function acpMcpServers(input: HarnessSessionInput): unknown[] {
  return (input.mcpServers ?? []).map((server) => {
    if (server.transport === 'http') {
      return {
        type: 'http',
        name: server.name,
        url: server.url ?? '',
        headers: Object.entries(server.headers ?? {}).map(([name, value]) => ({ name, value })),
      };
    }
    return {
      name: server.name,
      command: server.command ?? '',
      args: server.args ?? [],
      env: Object.entries(server.env ?? {}).map(([name, value]) => ({ name, value })),
    };
  });
}

export function acpInitializeParams(): Record<string, unknown> {
  return {
    protocolVersion: 1,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    clientInfo: { name: 'harnesys', version: '0.1.0' },
  };
}

export function contentBlockText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (!isRecord(content)) {
    return '';
  }
  const type = stringValue(content.type);
  if (type === 'text' || content.text !== undefined) {
    return stringValue(content.text) ?? '';
  }
  if (type === 'resource' && isRecord(content.resource)) {
    return stringValue(content.resource.text) ?? '';
  }
  if (type === 'resource_link') {
    return stringValue(content.title) ?? stringValue(content.uri) ?? '';
  }
  return '';
}

function toolContentPart(item: Record<string, unknown>): string {
  if (item.type === 'content') {
    return contentBlockText(item.content);
  }
  if (item.type === 'diff') {
    return `diff ${stringValue(item.path) ?? ''}`;
  }
  if (item.type === 'terminal') {
    return `terminal ${stringValue(item.terminalId) ?? ''}`;
  }
  return contentBlockText(item);
}

export function toolContentText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return '';
  }
  const parts: string[] = [];
  for (const item of content) {
    if (isRecord(item)) {
      const text = toolContentPart(item);
      if (text.length > 0) {
        parts.push(text);
      }
    }
  }
  return parts.join('\n');
}

export function selectPermissionOption(options: unknown[], approved: boolean): string | undefined {
  const parsed = options.filter(
    (option): option is Record<string, unknown> =>
      isRecord(option) && typeof option.optionId === 'string',
  );
  const preferred = approved ? ['allow_once', 'allow_always'] : ['reject_once', 'reject_always'];
  for (const kind of preferred) {
    const found = parsed.find((option) => option.kind === kind);
    if (found !== undefined) {
      return stringValue(found.optionId);
    }
  }
  const prefix = approved ? 'allow' : 'reject';
  const byKind = parsed.find(
    (option) => typeof option.kind === 'string' && option.kind.startsWith(prefix),
  );
  if (byKind !== undefined) {
    return stringValue(byKind.optionId);
  }
  const pattern = approved ? /allow|approve|accept|yes|once/i : /reject|deny|decline|no/i;
  const byName = parsed.find((option) =>
    pattern.test(`${stringValue(option.optionId) ?? ''} ${stringValue(option.name) ?? ''}`),
  );
  return byName === undefined ? undefined : stringValue(byName.optionId);
}

function toolNameOf(update: Record<string, unknown>): string {
  return (
    stringValue(update.name) ?? stringValue(update.title) ?? stringValue(update.kind) ?? 'tool'
  );
}

function finishedToolEvent(
  toolCallId: string,
  update: Record<string, unknown>,
  phase: 'completed' | 'failed',
  text: string,
): HarnessStreamEvent {
  let output: unknown;
  if (update.rawOutput !== undefined) {
    output = update.rawOutput;
  } else if (text.length > 0) {
    output = { content: text };
  }
  return {
    type: 'tool',
    phase,
    toolCallId,
    name: toolNameOf(update),
    ...(output === undefined ? {} : { output }),
    ...(phase === 'failed' ? { message: text || 'Tool failed' } : {}),
  };
}

function startedToolEvents(
  toolCallId: string,
  update: Record<string, unknown>,
  created: boolean,
  text: string,
  states: Map<string, AcpToolState>,
): HarnessStreamEvent[] {
  states.set(toolCallId, { phase: 'requested', lastText: text });
  const events: HarnessStreamEvent[] = [
    {
      type: 'tool',
      phase: 'requested',
      toolCallId,
      name: toolNameOf(update),
      input: update.rawInput ?? {},
    },
  ];
  if (created && text.length > 0) {
    states.set(toolCallId, { phase: 'streaming', lastText: text });
    events.push({
      type: 'tool',
      phase: 'streaming',
      toolCallId,
      name: toolNameOf(update),
      delta: text,
    });
  }
  return events;
}

export function acpToolUpdateEvents(
  update: Record<string, unknown>,
  created: boolean,
  states: Map<string, AcpToolState>,
): HarnessStreamEvent[] {
  const toolCallId = stringValue(update.toolCallId);
  if (toolCallId === undefined) {
    return [];
  }
  const previous = states.get(toolCallId);
  const status = stringValue(update.status);
  const text = toolContentText(update.content);
  if (status === 'completed' || status === 'failed') {
    const phase = status === 'failed' ? 'failed' : 'completed';
    if (previous?.phase === phase) {
      return [];
    }
    states.set(toolCallId, { phase, lastText: text });
    return [finishedToolEvent(toolCallId, update, phase, text)];
  }
  if (previous?.phase === 'completed' || previous?.phase === 'failed') {
    return [];
  }
  if (previous === undefined) {
    return startedToolEvents(toolCallId, update, created, text, states);
  }
  if (previous.phase === 'requested' || text !== previous.lastText) {
    states.set(toolCallId, { phase: 'streaming', lastText: text });
    return [
      {
        type: 'tool',
        phase: 'streaming',
        toolCallId,
        name: toolNameOf(update),
        delta: text !== previous.lastText ? text : '',
      },
    ];
  }
  return [];
}

function acpUsageEvent(usage: Record<string, unknown>, model: string): HarnessStreamEvent {
  const promptTokens = numberValue(usage.inputTokens) ?? 0;
  const generatedTokens = numberValue(usage.outputTokens) ?? 0;
  const reasoningTokens = numberValue(usage.thoughtTokens) ?? 0;
  const cacheReadTokens = numberValue(usage.cachedReadTokens) ?? 0;
  const cacheWriteTokens = numberValue(usage.cachedWriteTokens) ?? 0;
  return {
    type: 'model.usage',
    usage: {
      model,
      promptTokens,
      generatedTokens,
      totalTokens: numberValue(usage.totalTokens) ?? promptTokens + generatedTokens,
      ...(reasoningTokens > 0 ? { reasoningTokens } : {}),
      ...(cacheReadTokens > 0 ? { cacheReadTokens } : {}),
      ...(cacheWriteTokens > 0 ? { cacheWriteTokens } : {}),
    },
  };
}

export function acpPromptResponseEvents(
  response: unknown,
  model: string,
  turnText: string,
  cancelReason: string,
): HarnessStreamEvent[] {
  const record = isRecord(response) ? response : {};
  const events: HarnessStreamEvent[] = [];
  if (isRecord(record.usage)) {
    events.push(acpUsageEvent(record.usage, model));
  }
  const stopReason = stringValue(record.stopReason) ?? 'end_turn';
  if (stopReason === 'cancelled') {
    events.push({ type: 'run.cancelled', reason: cancelReason || 'cancelled' });
  } else {
    events.push({
      type: 'run.completed',
      ...(turnText.length > 0 ? { text: turnText } : {}),
    });
  }
  return events;
}
