// biome-ignore-all lint/style/noExcessiveLinesPerFile: Claude argv, stream mapping and model metadata stay together
import type { HarnessStreamEvent } from 'harnesys';
import type { HarnessMcpServerConfig, HarnessModelInfo, HarnessSessionInput } from '../driver.ts';
import { builtinToolPolicyFromOptions } from '../mcp-tool-scopes.ts';
import {
  containsControlCharacters,
  isRecord,
  numberValue,
  redactSecrets,
  stringValue,
} from './protocol.ts';

function claudeMcpServer(server: HarnessMcpServerConfig): unknown {
  if (server.transport === 'http') {
    return {
      type: 'http',
      url: server.url ?? '',
      ...(server.headers === undefined ? {} : { headers: server.headers }),
    };
  }
  return {
    type: 'stdio',
    command: server.command ?? '',
    ...(server.args === undefined ? {} : { args: server.args }),
    ...(server.env === undefined ? {} : { env: server.env }),
  };
}

function claudeMcpConfig(input: HarnessSessionInput): string | undefined {
  const servers = input.mcpServers ?? [];
  if (servers.length === 0) {
    return undefined;
  }
  const mcpServers: Record<string, unknown> = {};
  for (const server of servers) {
    mcpServers[server.name] = claudeMcpServer(server);
  }
  return JSON.stringify({ mcpServers });
}

export const CLAUDE_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export const CLAUDE_PERMISSION_MODES = [
  'acceptEdits',
  'auto',
  'bypassPermissions',
  'manual',
  'dontAsk',
  'plan',
] as const;

const SAFE_MODEL_PATTERN = /^[A-Za-z0-9._:/@,-]+$/;

export function validClaudeEffort(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return (CLAUDE_EFFORT_LEVELS as readonly string[]).includes(trimmed) ? trimmed : undefined;
}

export function validClaudePermissionMode(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return (CLAUDE_PERMISSION_MODES as readonly string[]).includes(trimmed) ? trimmed : undefined;
}

function validOptionString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength || containsControlCharacters(trimmed)) {
    return undefined;
  }
  return trimmed;
}

function validOptionStringList(value: unknown, maxItemLength: number): string[] {
  if (typeof value === 'string') {
    const single = validOptionString(value, maxItemLength);
    return single === undefined ? [] : [single];
  }
  if (!Array.isArray(value)) {
    return [];
  }
  const items: string[] = [];
  for (const entry of value) {
    const item = validOptionString(entry, maxItemLength);
    if (item !== undefined) {
      items.push(item);
    }
  }
  return items;
}

function appendClaudeBehaviorArgs(argv: string[], input: HarnessSessionInput): void {
  const effort = validClaudeEffort(input.effort ?? input.options?.effort);
  if (effort !== undefined) {
    argv.push('--effort', effort);
  }
  const permissionMode = validClaudePermissionMode(input.mode);
  if (permissionMode !== undefined) {
    argv.push('--permission-mode', permissionMode);
  }
  const options = isRecord(input.options) ? input.options : {};
  const allowedTools = validOptionStringList(options.allowedTools, 2000);
  if (allowedTools.length > 0) {
    argv.push('--allowed-tools', ...allowedTools);
  }
  const disallowedTools = validOptionStringList(options.disallowedTools, 2000);
  if (disallowedTools.length > 0) {
    argv.push('--disallowed-tools', ...disallowedTools);
  }
  const builtin = builtinToolPolicyFromOptions(input.options);
  if (builtin.mode === 'none') {
    argv.push('--tools', '');
  } else if (builtin.mode === 'selected') {
    const names = builtin.tools
      .filter((name) => /^[A-Za-z0-9_.:-]{1,100}$/.test(name))
      .slice(0, 100);
    argv.push('--tools', names.join(','));
  }
  const fallbackModel = validOptionString(options.fallbackModel, 256);
  if (fallbackModel !== undefined && SAFE_MODEL_PATTERN.test(fallbackModel)) {
    argv.push('--fallback-model', fallbackModel);
  }
  if (options.bare === true) {
    argv.push('--bare');
  }
  for (const dir of validOptionStringList(options.addDirs, 4096)) {
    argv.push('--add-dir', dir);
  }
}

export function buildClaudeArgv(input: HarnessSessionInput, binary: string): string[] {
  const argv = [
    binary,
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--permission-prompts',
    'host',
    '--permission-prompt-tool',
    'stdio',
  ];
  if (input.resumeNativeSessionId !== undefined) {
    argv.push('--resume', input.resumeNativeSessionId);
  }
  if (input.model !== undefined && input.model.trim().length > 0) {
    argv.push('--model', input.model);
  }
  appendClaudeBehaviorArgs(argv, input);
  if (input.instructions.trim().length > 0) {
    argv.push('--append-system-prompt', input.instructions);
  }
  const mcpConfig = claudeMcpConfig(input);
  if (mcpConfig !== undefined) {
    argv.push('--mcp-config', mcpConfig, '--strict-mcp-config');
  }
  if (!input.persistSession) {
    argv.push('--no-session-persistence');
  }
  return argv;
}

export function textFromClaudeContent(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return '';
  }
  const parts: string[] = [];
  for (const block of content) {
    if (typeof block === 'string') {
      parts.push(block);
    } else if (isRecord(block) && typeof block.text === 'string') {
      parts.push(block.text);
    }
  }
  return parts.join('\n');
}

export function claudeUsageEvent(
  frame: Record<string, unknown>,
  model: string,
): HarnessStreamEvent | null {
  const usage = isRecord(frame.usage) ? frame.usage : null;
  const cost = numberValue(frame.total_cost_usd);
  if (usage === null && cost === undefined) {
    return null;
  }
  const promptTokens = numberValue(usage?.input_tokens) ?? 0;
  const generatedTokens = numberValue(usage?.output_tokens) ?? 0;
  const details = isRecord(usage?.output_tokens_details) ? usage.output_tokens_details : null;
  const reasoningTokens = numberValue(details?.thinking_tokens) ?? 0;
  const cacheReadTokens = numberValue(usage?.cache_read_input_tokens) ?? 0;
  const cacheWriteTokens = numberValue(usage?.cache_creation_input_tokens) ?? 0;
  return {
    type: 'model.usage',
    usage: {
      model,
      promptTokens,
      generatedTokens,
      totalTokens: promptTokens + generatedTokens,
      ...(reasoningTokens > 0 ? { reasoningTokens } : {}),
      ...(cacheReadTokens > 0 ? { cacheReadTokens } : {}),
      ...(cacheWriteTokens > 0 ? { cacheWriteTokens } : {}),
      ...(cost === undefined ? {} : { providerCostUsd: cost }),
    },
    ...(cost === undefined ? {} : { costUsd: cost, pricingSource: 'provider' as const }),
  };
}

function claudeErrorMessage(
  frame: Record<string, unknown>,
  subtype: string,
  resultText: string,
): string {
  const errors = Array.isArray(frame.errors)
    ? frame.errors.filter((item): item is string => typeof item === 'string')
    : [];
  const raw = resultText || errors.join('; ') || `Claude run failed (${subtype})`;
  return redactSecrets(raw).slice(0, 1200);
}

export function claudeResultEvents(
  frame: Record<string, unknown>,
  model: string,
  turnText: string,
): HarnessStreamEvent[] {
  const events: HarnessStreamEvent[] = [];
  const usageEvent = claudeUsageEvent(frame, model);
  if (usageEvent !== null) {
    events.push(usageEvent);
  }
  const subtype = stringValue(frame.subtype) ?? 'result';
  const resultText = stringValue(frame.result) ?? '';
  if (frame.is_error === true || subtype !== 'success') {
    events.push({
      type: 'run.failed',
      code: subtype === 'success' ? 'claude_error' : `claude_${subtype}`,
      message: claudeErrorMessage(frame, subtype, resultText),
    });
    return events;
  }
  const text = resultText.length > 0 ? resultText : turnText;
  events.push({ type: 'run.completed', ...(text.length > 0 ? { text } : {}) });
  return events;
}

export function claudeToolResultEvent(
  block: Record<string, unknown>,
  toolNames: Map<string, string>,
): HarnessStreamEvent {
  const toolCallId = stringValue(block.tool_use_id) ?? 'tool';
  const name = toolNames.get(toolCallId) ?? 'tool';
  const output = textFromClaudeContent(block.content);
  const failed = block.is_error === true;
  toolNames.delete(toolCallId);
  return {
    type: 'tool',
    phase: failed ? 'failed' : 'completed',
    toolCallId,
    name,
    output: failed ? { error: output } : output,
    ...(failed ? { message: output || 'Tool failed' } : {}),
  };
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed.length > 0 && !out.includes(trimmed)) {
        out.push(trimmed);
      }
    } else if (isRecord(item)) {
      const effort = stringValue(item.effort) ?? stringValue(item.value) ?? stringValue(item.id);
      if (effort !== undefined && effort.trim().length > 0 && !out.includes(effort.trim())) {
        out.push(effort.trim());
      }
    }
  }
  return out;
}

function claudeEffortsOf(item: Record<string, unknown>): string[] {
  const explicit = [
    ...stringList(item.efforts),
    ...stringList(item.supportedEfforts),
    ...stringList(item.supported_efforts),
  ];
  const unique: string[] = [];
  for (const effort of explicit) {
    if (!unique.includes(effort)) {
      unique.push(effort);
    }
  }
  return unique.length > 0 ? unique : [...CLAUDE_EFFORT_LEVELS];
}

function mapClaudeModel(item: Record<string, unknown>): HarnessModelInfo | null {
  const value = stringValue(item.value) ?? stringValue(item.resolvedModel);
  if (value === undefined || value.length === 0) {
    return null;
  }
  const efforts = claudeEffortsOf(item);
  const rawDefault = stringValue(item.defaultEffort) ?? stringValue(item.default_effort);
  const defaultEffort =
    rawDefault !== undefined && efforts.includes(rawDefault) ? rawDefault : undefined;
  return {
    id: value,
    label: stringValue(item.displayName) ?? value,
    model: stringValue(item.resolvedModel) ?? value,
    efforts,
    ...(defaultEffort === undefined ? {} : { defaultEffort }),
  };
}

export function parseClaudeModelsFrame(line: string, requestId: string): HarnessModelInfo[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.type !== 'control_response' || !isRecord(parsed.response)) {
    return null;
  }
  if (parsed.response.request_id !== requestId) {
    return null;
  }
  const response = isRecord(parsed.response.response) ? parsed.response.response : {};
  const models = Array.isArray(response.models) ? response.models : [];
  const mapped: HarnessModelInfo[] = [];
  for (const item of models) {
    if (!isRecord(item)) {
      continue;
    }
    const model = mapClaudeModel(item);
    if (model !== null) {
      mapped.push(model);
    }
  }
  return mapped;
}
