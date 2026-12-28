// biome-ignore-all lint/style/noExcessiveLinesPerFile: Codex app-server protocol mapping, HITL and result builders live together
import { resolve as resolvePath } from 'node:path';
import type { HarnessStreamEvent } from 'harnesys';
import type {
  HarnessMcpServerConfig,
  HarnessPermissionReply,
  HarnessSessionInput,
} from '../driver.ts';
import { builtinToolPolicyFromOptions } from '../mcp-tool-scopes.ts';
import { validCodexApprovalPolicy, validCodexSandbox } from './codex-options.ts';
import { isRecord, stringValue } from './protocol.ts';

export type CodexPermissionKind =
  | 'command'
  | 'file'
  | 'elicitation'
  | 'user_input'
  | 'permissions'
  | 'legacy_exec'
  | 'legacy_patch';

export interface CodexApprovalMapping {
  kind: CodexPermissionKind;
  ask: Extract<HarnessStreamEvent, { type: 'ask' }>;
}

function codexMcpServer(server: HarnessMcpServerConfig): Record<string, unknown> {
  if (server.transport === 'http') {
    return {
      url: server.url ?? '',
      ...(server.headers === undefined ? {} : { http_headers: server.headers }),
    };
  }
  return {
    command: server.command ?? '',
    ...(server.args === undefined ? {} : { args: server.args }),
    ...(server.env === undefined ? {} : { env: server.env }),
  };
}

export function codexMcpConfig(input: HarnessSessionInput): Record<string, unknown> | null {
  const servers = input.mcpServers ?? [];
  if (servers.length === 0) {
    return null;
  }
  const config: Record<string, unknown> = {};
  if (servers.some((server) => server.name.includes('.'))) {
    const table: Record<string, unknown> = {};
    for (const server of servers) {
      table[server.name] = codexMcpServer(server);
    }
    config.mcp_servers = table;
    return config;
  }
  for (const server of servers) {
    config[`mcp_servers.${server.name}`] = codexMcpServer(server);
  }
  return config;
}

export function codexThreadParams(
  input: HarnessSessionInput,
  forResume = false,
): Record<string, unknown> {
  const approval = validCodexApprovalPolicy(input.options?.approvalPolicy) ?? 'on-request';
  const sandbox = validCodexSandbox(input.options?.sandbox) ?? 'workspace-write';
  const model = input.model?.trim();
  const params: Record<string, unknown> = {
    cwd: resolvePath(input.cwd || process.cwd()),
    approvalPolicy: approval,
    sandbox,
    ...(model !== undefined && model.length > 0 ? { model } : {}),
    ...(input.instructions.trim().length > 0 ? { developerInstructions: input.instructions } : {}),
    ...(!forResume && !input.persistSession ? { ephemeral: true } : {}),
  };
  const config = codexMcpConfig(input);
  const builtin = builtinToolPolicyFromOptions(input.options);
  const disableWebSearch =
    builtin.mode === 'none' ||
    (builtin.mode === 'selected' && !builtin.tools.includes('web_search'));
  const mergedConfig: Record<string, unknown> = {
    ...(config ?? {}),
    ...(disableWebSearch ? { web_search: 'disabled' } : {}),
  };
  if (Object.keys(mergedConfig).length > 0) {
    params.config = mergedConfig;
  }
  return params;
}

export function codexErrorCode(value: unknown): string | undefined {
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  if (isRecord(value)) {
    return Object.keys(value)[0];
  }
  return undefined;
}

export function contentText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return '';
  }
  const parts: string[] = [];
  for (const entry of content) {
    if (typeof entry === 'string') {
      parts.push(entry);
    } else if (isRecord(entry)) {
      const text = stringValue(entry.text) ?? stringValue(entry.content);
      if (text !== undefined) {
        parts.push(text);
      }
    }
  }
  return parts.join('\n');
}

function permissionAsk(
  askId: string,
  prompt: string,
  name: string,
  input: unknown,
  toolCallId: string,
): Extract<HarnessStreamEvent, { type: 'ask' }> {
  return {
    type: 'ask',
    askId,
    schema: {},
    source: 'permission',
    prompt: prompt.slice(0, 600),
    tool: { name, input, toolCallId },
  };
}

type RequestMapper = (
  params: Record<string, unknown>,
  nativeId: number | string,
) => CodexApprovalMapping;

function commandApproval(
  params: Record<string, unknown>,
  nativeId: number | string,
): CodexApprovalMapping {
  const askId = String(nativeId);
  const itemId = stringValue(params.itemId) ?? askId;
  const prompt =
    stringValue(params.reason)?.trim() || `Run command: ${stringValue(params.command) ?? ''}`;
  return {
    kind: 'command',
    ask: permissionAsk(
      askId,
      prompt,
      'shell',
      { command: params.command, cwd: params.cwd },
      itemId,
    ),
  };
}

function fileApproval(
  params: Record<string, unknown>,
  nativeId: number | string,
): CodexApprovalMapping {
  const askId = String(nativeId);
  const itemId = stringValue(params.itemId) ?? askId;
  const prompt = stringValue(params.reason)?.trim() || 'Approve file changes';
  return { kind: 'file', ask: permissionAsk(askId, prompt, 'apply_patch', params, itemId) };
}

interface ElicitationSchemaField {
  key: string;
  schema: Record<string, unknown>;
}

function elicitationSchemaFields(params: Record<string, unknown>): ElicitationSchemaField[] {
  const requested = isRecord(params.requestedSchema) ? params.requestedSchema : {};
  const properties = isRecord(requested.properties) ? requested.properties : {};
  const fields: ElicitationSchemaField[] = [];
  for (const [key, value] of Object.entries(properties)) {
    if (isRecord(value)) {
      fields.push({ key, schema: value });
    }
  }
  return fields;
}

function isPermissionElicitation(fields: readonly ElicitationSchemaField[]): boolean {
  if (fields.length !== 1) {
    return false;
  }
  const field = fields[0];
  return field?.key === 'approved' && field.schema.type === 'boolean';
}

function schemaOptionsOf(field: ElicitationSchemaField | undefined): Array<{
  id: string;
  label: string;
}> {
  if (field === undefined) {
    return [];
  }
  const source =
    Array.isArray(field.schema.enum) || typeof field.schema.items === 'object'
      ? field.schema
      : undefined;
  if (source === undefined) {
    return [];
  }
  const items = isRecord(source.items) ? source.items : source;
  const values = Array.isArray(items.enum)
    ? items.enum.filter((entry): entry is string => typeof entry === 'string')
    : [];
  const names = Array.isArray(items.enumNames)
    ? items.enumNames.filter((entry): entry is string => typeof entry === 'string')
    : [];
  return values.map((value, index) => ({ id: value, label: names[index] ?? value }));
}

function elicitationModeOf(params: Record<string, unknown>): string {
  return stringValue(params.mode) ?? 'form';
}

function permissionToolNameOfPrompt(prompt: string): string | undefined {
  const match = prompt.match(/^allow (?:tool:)?([A-Za-z0-9_.:-]+)\??$/);
  return match?.[1];
}

function elicitationApproval(
  params: Record<string, unknown>,
  nativeId: number | string,
): CodexApprovalMapping {
  const askId = String(nativeId);
  const server = stringValue(params.serverName) ?? 'unknown';
  const mode = elicitationModeOf(params);
  const message =
    stringValue(params.message)?.trim() ||
    (mode === 'url'
      ? `Open ${stringValue(params.url) ?? 'link'}`
      : `MCP server ${server} requests input`);
  const fields = elicitationSchemaFields(params);
  if (isPermissionElicitation(fields)) {
    return {
      kind: 'elicitation',
      ask: permissionAsk(
        askId,
        message,
        permissionToolNameOfPrompt(message) ?? 'mcp_elicitation',
        params,
        askId,
      ),
    };
  }
  const property = fields.find((field) => field.key === 'answer') ?? fields[0];
  const options = schemaOptionsOf(property);
  const multi =
    property?.schema.type === 'array' ||
    property?.schema.type === 'multiselect' ||
    property?.schema.type === 'multi-select';
  return {
    kind: 'elicitation',
    ask: {
      type: 'ask',
      askId,
      schema: {
        type: 'object',
        ...(options.length > 0 ? { options } : {}),
        ...(multi ? { multi: true } : {}),
      },
      source: 'ask_user',
      prompt: message,
    },
  };
}

function permissionsApproval(
  params: Record<string, unknown>,
  nativeId: number | string,
): CodexApprovalMapping {
  const askId = String(nativeId);
  const itemId = stringValue(params.itemId) ?? askId;
  const prompt = stringValue(params.reason)?.trim() || 'Approve additional permissions';
  return { kind: 'permissions', ask: permissionAsk(askId, prompt, 'permissions', params, itemId) };
}

function userInputRequest(
  params: Record<string, unknown>,
  nativeId: number | string,
): CodexApprovalMapping {
  const askId = String(nativeId);
  const questions = Array.isArray(params.questions) ? params.questions : [];
  const first = isRecord(questions[0]) ? questions[0] : {};
  const rawOptions = Array.isArray(first.options) ? first.options : [];
  const options = rawOptions
    .map((option) => (isRecord(option) ? option : undefined))
    .map((option) => {
      if (option === undefined) {
        return null;
      }
      const label = stringValue(option.label);
      return label === undefined ? null : { id: label, label };
    })
    .filter((option): option is { id: string; label: string } => option !== null);
  return {
    kind: 'user_input',
    ask: {
      type: 'ask',
      askId,
      schema: { type: 'object', ...(options.length > 0 ? { options } : {}) },
      source: 'ask_user',
      prompt: stringValue(first.question) ?? 'User input required',
    },
  };
}

function legacyApproval(
  method: string,
  params: Record<string, unknown>,
  nativeId: number | string,
): CodexApprovalMapping {
  const askId = String(nativeId);
  const legacy = method === 'execCommandApproval';
  const prompt =
    stringValue(params.reason)?.trim() ||
    (legacy ? `Run command: ${contentText(params.command)}` : 'Approve file changes');
  return {
    kind: legacy ? 'legacy_exec' : 'legacy_patch',
    ask: permissionAsk(
      askId,
      prompt,
      legacy ? 'shell' : 'apply_patch',
      params,
      stringValue(params.callId) ?? askId,
    ),
  };
}

const REQUEST_MAPPERS: Record<string, RequestMapper> = {
  'item/commandExecution/requestApproval': commandApproval,
  'item/fileChange/requestApproval': fileApproval,
  'mcpServer/elicitation/request': elicitationApproval,
  'item/permissions/requestApproval': permissionsApproval,
  'item/tool/requestUserInput': userInputRequest,
  'tool/requestUserInput': userInputRequest,
  execCommandApproval: (params, nativeId) =>
    legacyApproval('execCommandApproval', params, nativeId),
  applyPatchApproval: (params, nativeId) => legacyApproval('applyPatchApproval', params, nativeId),
};

export function mapCodexServerRequest(
  method: string,
  params: Record<string, unknown>,
  nativeId: number | string,
): CodexApprovalMapping | null {
  const mapper = REQUEST_MAPPERS[method];
  return mapper === undefined ? null : mapper(params, nativeId);
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: mapping interactive question answers handles options, free text and denial
function userInputResult(params: Record<string, unknown>, reply: HarnessPermissionReply): unknown {
  const questions = Array.isArray(params.questions) ? params.questions : [];
  const payload = isRecord(reply.payload) ? reply.payload : {};
  const optionIds = Array.isArray(payload.optionIds)
    ? payload.optionIds.filter((entry): entry is string => typeof entry === 'string')
    : [];
  const text =
    typeof payload.text === 'string' && payload.text.trim() !== ''
      ? payload.text.trim()
      : (reply.note?.trim() ?? '');
  let selected: string[] = [];
  if (optionIds.length > 0) {
    selected = optionIds;
  } else if (text.length > 0) {
    selected = [text];
  }
  const answers: Record<string, unknown> = {};
  for (const question of questions) {
    if (!isRecord(question)) {
      continue;
    }
    const id = stringValue(question.id);
    if (id !== undefined) {
      answers[id] = { answers: reply.approved ? selected : [] };
    }
  }
  return { answers };
}

type PermissionResultBuilder = (
  params: Record<string, unknown>,
  reply: HarnessPermissionReply,
) => unknown;

function decisionResult(_params: Record<string, unknown>, reply: HarnessPermissionReply): unknown {
  return { decision: reply.approved ? 'accept' : 'decline' };
}

function numberFromPayload(payload: Record<string, unknown>, key: string): number {
  const direct = payload[key];
  if (typeof direct === 'number' && Number.isFinite(direct)) {
    return direct;
  }
  if (typeof payload.text === 'string' && payload.text.trim() !== '') {
    const parsed = Number(payload.text);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return 0;
}

function stringFromPayload(payload: Record<string, unknown>, key: string): string {
  const direct = payload[key];
  if (typeof direct === 'string') {
    return direct;
  }
  if (Array.isArray(payload.optionIds)) {
    const first = payload.optionIds.find((entry): entry is string => typeof entry === 'string');
    if (first !== undefined) {
      return first;
    }
  }
  return typeof payload.text === 'string' ? payload.text : '';
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: form field serialization covers each MCP primitive type
function elicitationContentOf(
  params: Record<string, unknown>,
  payload: unknown,
  reply: HarnessPermissionReply,
): Record<string, unknown> {
  const record = isRecord(payload) ? payload : {};
  const fields = elicitationSchemaFields(params);
  if (fields.length === 0) {
    return record;
  }
  const content: Record<string, unknown> = {};
  for (const field of fields) {
    const type = stringValue(field.schema.type) ?? 'string';
    if (type === 'boolean') {
      let value = reply.approved;
      const direct = record[field.key];
      if (typeof direct === 'boolean') {
        value = direct;
      } else if (typeof record.approved === 'boolean') {
        value = record.approved;
      }
      content[field.key] = value;
      continue;
    }
    if (type === 'array' || type === 'multiselect' || type === 'multi-select') {
      const direct = record[field.key];
      if (Array.isArray(direct)) {
        content[field.key] = direct;
      } else if (Array.isArray(record.optionIds)) {
        content[field.key] = record.optionIds;
      } else if (typeof record.text === 'string' && record.text.length > 0) {
        content[field.key] = [record.text];
      } else {
        content[field.key] = [];
      }
      continue;
    }
    if (type === 'number' || type === 'integer') {
      content[field.key] = numberFromPayload(record, field.key);
      continue;
    }
    content[field.key] = stringFromPayload(record, field.key);
  }
  return content;
}

function elicitationResult(
  params: Record<string, unknown>,
  reply: HarnessPermissionReply,
): unknown {
  if (!reply.approved) {
    return { action: 'decline', content: null };
  }
  return {
    action: 'accept',
    content: elicitationContentOf(params, reply.payload, reply),
  };
}

function permissionsResult(
  params: Record<string, unknown>,
  reply: HarnessPermissionReply,
): unknown {
  const requested = isRecord(params.permissions) ? params.permissions : {};
  return { permissions: reply.approved ? requested : {} };
}

function legacyPermissionResult(
  _params: Record<string, unknown>,
  reply: HarnessPermissionReply,
): unknown {
  if (reply.approved) {
    return 'approved';
  }
  return { denied: { rejection: reply.note?.trim() || 'Denied' } };
}

const PERMISSION_RESULTS: Record<CodexPermissionKind, PermissionResultBuilder> = {
  command: decisionResult,
  file: decisionResult,
  elicitation: elicitationResult,
  user_input: userInputResult,
  permissions: permissionsResult,
  legacy_exec: legacyPermissionResult,
  legacy_patch: legacyPermissionResult,
};

export function codexPermissionResult(
  kind: CodexPermissionKind,
  params: Record<string, unknown>,
  reply: HarnessPermissionReply,
): unknown {
  return PERMISSION_RESULTS[kind](params, reply);
}

export function codexCancelResult(
  kind: CodexPermissionKind,
  params: Record<string, unknown>,
): unknown {
  if (kind === 'command' || kind === 'file') {
    return { decision: 'cancel' };
  }
  if (kind === 'elicitation') {
    return { action: 'cancel' };
  }
  if (kind === 'legacy_exec' || kind === 'legacy_patch') {
    return 'abort';
  }
  return codexPermissionResult(kind, params, { approved: false, note: 'Cancelled' });
}
