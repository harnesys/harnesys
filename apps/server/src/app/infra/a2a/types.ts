// biome-ignore-all lint/style/noExcessiveLinesPerFile: self-contained A2A v1.0 protocol types and parsers
import { randomUUID } from 'node:crypto';

export const A2A_PROTOCOL_VERSION = '1.0';
export const A2A_JSONRPC_BINDING = 'JSONRPC';
export const A2A_ERROR_DOMAIN = 'a2a-protocol.org';
export const A2A_TEXT_MEDIA_TYPE = 'text/plain';

export const A2A_METHODS = {
  sendMessage: 'SendMessage',
  sendStreamingMessage: 'SendStreamingMessage',
  getTask: 'GetTask',
  listTasks: 'ListTasks',
  cancelTask: 'CancelTask',
  subscribeToTask: 'SubscribeToTask',
  createPushConfig: 'CreateTaskPushNotificationConfig',
  getPushConfig: 'GetTaskPushNotificationConfig',
  listPushConfigs: 'ListTaskPushNotificationConfigs',
  deletePushConfig: 'DeleteTaskPushNotificationConfig',
  getExtendedAgentCard: 'GetExtendedAgentCard',
} as const;

export type A2AMethod = (typeof A2A_METHODS)[keyof typeof A2A_METHODS];

const LEGACY_METHOD_ALIASES: Readonly<Record<string, A2AMethod>> = {
  'message/send': A2A_METHODS.sendMessage,
  'message/stream': A2A_METHODS.sendStreamingMessage,
  'tasks/get': A2A_METHODS.getTask,
  'tasks/list': A2A_METHODS.listTasks,
  'tasks/cancel': A2A_METHODS.cancelTask,
  'tasks/resubscribe': A2A_METHODS.subscribeToTask,
  'tasks/pushNotificationConfig/set': A2A_METHODS.createPushConfig,
  'tasks/pushNotificationConfig/get': A2A_METHODS.getPushConfig,
  'tasks/pushNotificationConfig/list': A2A_METHODS.listPushConfigs,
  'tasks/pushNotificationConfig/delete': A2A_METHODS.deletePushConfig,
  'agent/getAuthenticatedExtendedCard': A2A_METHODS.getExtendedAgentCard,
  'agent/authenticatedExtendedCard': A2A_METHODS.getExtendedAgentCard,
};

const WRITE_CAPABILITY_METHODS: ReadonlySet<A2AMethod> = new Set([
  A2A_METHODS.sendMessage,
  A2A_METHODS.sendStreamingMessage,
  A2A_METHODS.cancelTask,
  A2A_METHODS.subscribeToTask,
  A2A_METHODS.createPushConfig,
  A2A_METHODS.deletePushConfig,
]);

const READ_CAPABILITY_METHODS: ReadonlySet<A2AMethod> = new Set([
  A2A_METHODS.getTask,
  A2A_METHODS.listTasks,
  A2A_METHODS.getPushConfig,
  A2A_METHODS.listPushConfigs,
  A2A_METHODS.getExtendedAgentCard,
]);

export function canonicalA2AMethod(method: string): A2AMethod | null {
  if (method in LEGACY_METHOD_ALIASES) {
    return LEGACY_METHOD_ALIASES[method] ?? null;
  }
  for (const canonical of Object.values(A2A_METHODS)) {
    if (method === canonical) {
      return canonical;
    }
  }
  return null;
}

export function requiredCapabilityForMethod(method: string): 'desk.read' | 'desk.write' | null {
  const canonical = canonicalA2AMethod(method);
  if (canonical === null) {
    return null;
  }
  if (WRITE_CAPABILITY_METHODS.has(canonical)) {
    return 'desk.write';
  }
  if (READ_CAPABILITY_METHODS.has(canonical)) {
    return 'desk.read';
  }
  return null;
}

export type A2ATaskState =
  | 'TASK_STATE_SUBMITTED'
  | 'TASK_STATE_WORKING'
  | 'TASK_STATE_COMPLETED'
  | 'TASK_STATE_FAILED'
  | 'TASK_STATE_CANCELED'
  | 'TASK_STATE_INPUT_REQUIRED'
  | 'TASK_STATE_REJECTED'
  | 'TASK_STATE_AUTH_REQUIRED';

export const A2A_TERMINAL_STATES: ReadonlySet<A2ATaskState> = new Set([
  'TASK_STATE_COMPLETED',
  'TASK_STATE_FAILED',
  'TASK_STATE_CANCELED',
  'TASK_STATE_REJECTED',
]);

export const A2A_INTERRUPTED_STATES: ReadonlySet<A2ATaskState> = new Set([
  'TASK_STATE_INPUT_REQUIRED',
  'TASK_STATE_AUTH_REQUIRED',
]);

export function isA2ATaskTerminal(state: A2ATaskState): boolean {
  return A2A_TERMINAL_STATES.has(state);
}

export function isA2ATaskStreamEnd(state: A2ATaskState): boolean {
  return A2A_TERMINAL_STATES.has(state) || A2A_INTERRUPTED_STATES.has(state);
}

export type A2AMessageRole = 'ROLE_USER' | 'ROLE_AGENT';

export interface A2APart {
  text?: string;
  raw?: string;
  url?: string;
  data?: unknown;
  mediaType?: string;
  filename?: string;
  metadata?: Record<string, unknown>;
}

export interface A2AMessage {
  messageId: string;
  contextId?: string;
  taskId?: string;
  role: A2AMessageRole;
  parts: A2APart[];
  metadata?: Record<string, unknown>;
  extensions?: string[];
  referenceTaskIds?: string[];
}

export interface A2AArtifact {
  artifactId: string;
  name?: string;
  description?: string;
  parts: A2APart[];
  metadata?: Record<string, unknown>;
  extensions?: string[];
}

export interface A2ATaskStatus {
  state: A2ATaskState;
  message?: A2AMessage;
  timestamp?: string;
}

export interface A2ATask {
  id: string;
  contextId: string;
  status: A2ATaskStatus;
  artifacts?: A2AArtifact[];
  history?: A2AMessage[];
  metadata?: Record<string, unknown>;
  createdAt?: string;
  lastModified?: string;
}

export interface A2ATaskStatusUpdateEvent {
  taskId: string;
  contextId: string;
  status: A2ATaskStatus;
  metadata?: Record<string, unknown>;
}

export interface A2ATaskArtifactUpdateEvent {
  taskId: string;
  contextId: string;
  artifact: A2AArtifact;
  append?: boolean;
  lastChunk?: boolean;
  metadata?: Record<string, unknown>;
}

export type A2AStreamResponse =
  | { task: A2ATask }
  | { message: A2AMessage }
  | { statusUpdate: A2ATaskStatusUpdateEvent }
  | { artifactUpdate: A2ATaskArtifactUpdateEvent };

export interface A2ASendMessageConfiguration {
  acceptedOutputModes?: string[];
  historyLength?: number;
  returnImmediately?: boolean;
}

export interface A2ASendMessageParams {
  message: A2AMessage;
  configuration?: A2ASendMessageConfiguration;
  metadata?: Record<string, unknown>;
}

export interface A2AGetTaskParams {
  id: string;
  historyLength?: number;
}

export interface A2ACancelTaskParams {
  id: string;
}

export interface A2AListTasksParams {
  contextId?: string;
  state?: A2ATaskState;
  pageSize: number;
  pageToken?: string;
  historyLength?: number;
  includeArtifacts: boolean;
}

export interface A2AListTasksResult {
  tasks: A2ATask[];
  nextPageToken?: string;
  pageSize: number;
  totalSize: number;
}

export interface A2ASubscribeToTaskParams {
  id: string;
  historyLength?: number;
}

export interface A2APushNotificationConfig {
  id: string;
  taskId: string;
  url: string;
  token?: string;
  authentication?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export interface A2AAgentInterface {
  url: string;
  protocolBinding: string;
  protocolVersion: string;
}

export interface A2AAgentSkill {
  id: string;
  name: string;
  description: string;
  tags: string[];
  examples?: string[];
  inputModes?: string[];
  outputModes?: string[];
}

export interface A2AAgentCard {
  name: string;
  description: string;
  supportedInterfaces: A2AAgentInterface[];
  version: string;
  capabilities: {
    streaming: boolean;
    pushNotifications: boolean;
    extendedAgentCard: boolean;
  };
  securitySchemes: Record<string, unknown>;
  securityRequirements: Array<Record<string, unknown>>;
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: A2AAgentSkill[];
}

export interface A2AAgentProfile {
  name: string;
  role: string;
  instructions: string;
  skills: string[];
  version?: string;
}

export function buildAgentCard(input: { agent: A2AAgentProfile; rpcUrl: string }): A2AAgentCard {
  const { agent, rpcUrl } = input;
  const skills: A2AAgentSkill[] =
    agent.skills.length > 0
      ? agent.skills.map((skill) => ({
          id: skill,
          name: skill,
          description: `Agent skill: ${skill}`,
          tags: [],
        }))
      : [
          {
            id: 'general',
            name: agent.name,
            description: agent.role.trim() || agent.name,
            tags: [],
          },
        ];
  return {
    name: agent.name,
    description: agent.instructions.trim() || agent.role.trim() || agent.name,
    supportedInterfaces: [
      {
        url: rpcUrl,
        protocolBinding: A2A_JSONRPC_BINDING,
        protocolVersion: A2A_PROTOCOL_VERSION,
      },
    ],
    version: agent.version ?? '1.0.0',
    capabilities: {
      streaming: true,
      pushNotifications: true,
      extendedAgentCard: true,
    },
    securitySchemes: {
      bearerAuth: {
        httpAuthSecurityScheme: {
          scheme: 'Bearer',
          bearerFormat: 'opaque',
          description: 'Organization/agent-scoped Harnesys A2A bearer token',
        },
      },
    },
    securityRequirements: [
      {
        schemes: {
          bearerAuth: { list: [] },
        },
      },
    ],
    defaultInputModes: [A2A_TEXT_MEDIA_TYPE],
    defaultOutputModes: [A2A_TEXT_MEDIA_TYPE],
    skills,
  };
}

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: JsonRpcId;
  method: string;
  params?: unknown;
}

export interface JsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcErrorResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  error: JsonRpcErrorObject;
}

export interface JsonRpcSuccessResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result: unknown;
}

export type JsonRpcResponse = JsonRpcSuccessResponse | JsonRpcErrorResponse;

export const A2A_ERROR_CODES = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internalError: -32603,
  taskNotFound: -32001,
  taskNotCancelable: -32002,
  pushNotificationNotSupported: -32003,
  unsupportedOperation: -32004,
  contentNotSupported: -32005,
  pushNotificationConfigNotFound: -32006,
} as const;

export class A2AProtocolError extends Error {
  readonly code: number;
  readonly reason: string;
  readonly metadata?: Record<string, string>;
  readonly httpStatus: number;

  constructor(input: {
    code: number;
    message: string;
    reason: string;
    metadata?: Record<string, string>;
    httpStatus?: number;
  }) {
    super(input.message);
    this.name = 'A2AProtocolError';
    this.code = input.code;
    this.reason = input.reason;
    this.metadata = input.metadata;
    this.httpStatus = input.httpStatus ?? 200;
  }
}

export class A2AAuthError extends Error {
  readonly status: 401 | 403;
  readonly code: string;

  constructor(status: 401 | 403, code: string, message: string) {
    super(message);
    this.name = 'A2AAuthError';
    this.status = status;
    this.code = code;
  }
}

export function a2aErrorInfo(reason: string, metadata?: Record<string, string>): unknown {
  const info: Record<string, unknown> = {
    '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
    reason,
    domain: A2A_ERROR_DOMAIN,
  };
  if (metadata !== undefined && Object.keys(metadata).length > 0) {
    info.metadata = metadata;
  }
  return info;
}

export function jsonRpcErrorResponse(input: {
  id: JsonRpcId;
  code: number;
  message: string;
  reason: string;
  metadata?: Record<string, string>;
  data?: unknown;
}): JsonRpcErrorResponse {
  return {
    jsonrpc: '2.0',
    id: input.id,
    error: {
      code: input.code,
      message: input.message,
      data: input.data ?? [a2aErrorInfo(input.reason, input.metadata)],
    },
  };
}

export function jsonRpcSuccessResponse(id: JsonRpcId, result: unknown): JsonRpcSuccessResponse {
  return { jsonrpc: '2.0', id, result };
}

export function jsonRpcIdOf(payload: unknown): JsonRpcId {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const id = (payload as { id?: unknown }).id;
  if (typeof id === 'string' || typeof id === 'number' || id === null) {
    return id;
  }
  return null;
}

export function parseJsonRpcRequest(payload: unknown): JsonRpcRequest {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new A2AProtocolError({
      code: A2A_ERROR_CODES.invalidRequest,
      message: 'Invalid Request',
      reason: 'INVALID_REQUEST',
      httpStatus: 400,
    });
  }
  const record = payload as Record<string, unknown>;
  if (record.jsonrpc !== '2.0') {
    throw new A2AProtocolError({
      code: A2A_ERROR_CODES.invalidRequest,
      message: 'Invalid Request: jsonrpc must be "2.0"',
      reason: 'INVALID_REQUEST',
      httpStatus: 400,
    });
  }
  if (typeof record.method !== 'string' || record.method.trim().length === 0) {
    throw new A2AProtocolError({
      code: A2A_ERROR_CODES.invalidRequest,
      message: 'Invalid Request: method must be a non-empty string',
      reason: 'INVALID_REQUEST',
      httpStatus: 400,
    });
  }
  if (
    record.id !== undefined &&
    record.id !== null &&
    typeof record.id !== 'string' &&
    typeof record.id !== 'number'
  ) {
    throw new A2AProtocolError({
      code: A2A_ERROR_CODES.invalidRequest,
      message: 'Invalid Request: id must be a string, number, or null',
      reason: 'INVALID_REQUEST',
      httpStatus: 400,
    });
  }
  return {
    jsonrpc: '2.0',
    ...(record.id === undefined ? {} : { id: record.id as JsonRpcId }),
    method: record.method,
    ...(record.params === undefined ? {} : { params: record.params }),
  };
}

export function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalidParams(`${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

export function invalidParams(message: string): A2AProtocolError {
  return new A2AProtocolError({
    code: A2A_ERROR_CODES.invalidParams,
    message,
    reason: 'INVALID_PARAMS',
  });
}

function isFilePart(part: Record<string, unknown>): boolean {
  return (
    'file' in part ||
    'fileWithUri' in part ||
    'fileWithBytes' in part ||
    typeof part.url === 'string' ||
    typeof part.uri === 'string' ||
    typeof part.raw === 'string' ||
    typeof part.bytes === 'string'
  );
}

function fileNotSupportedError(): A2AProtocolError {
  return new A2AProtocolError({
    code: A2A_ERROR_CODES.contentNotSupported,
    message: 'File message parts are not supported; pass text or data parts',
    reason: 'CONTENT_TYPE_NOT_SUPPORTED',
  });
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: validates and normalizes A2A text/data/file parts
function parseMessageParts(parts: unknown): { parts: A2APart[]; text: string } | null {
  if (!Array.isArray(parts) || parts.length === 0) {
    return null;
  }
  const normalized: A2APart[] = [];
  const promptParts: string[] = [];
  for (const rawPart of parts) {
    if (typeof rawPart !== 'object' || rawPart === null || Array.isArray(rawPart)) {
      throw invalidParams('message.parts entries must be objects');
    }
    const part = rawPart as Record<string, unknown>;
    if (typeof part.text === 'string') {
      const normalizedPart: A2APart = { text: part.text };
      if (typeof part.mediaType === 'string') {
        normalizedPart.mediaType = part.mediaType;
      }
      if (isStringRecord(part.metadata)) {
        normalizedPart.metadata = part.metadata;
      }
      normalized.push(normalizedPart);
      promptParts.push(part.text);
      continue;
    }
    if ('data' in part && part.data !== undefined) {
      const normalizedPart: A2APart = { data: part.data };
      if (typeof part.mediaType === 'string') {
        normalizedPart.mediaType = part.mediaType;
      }
      if (isStringRecord(part.metadata)) {
        normalizedPart.metadata = part.metadata;
      }
      normalized.push(normalizedPart);
      promptParts.push(JSON.stringify(part.data) ?? 'null');
      continue;
    }
    if (isFilePart(part)) {
      throw fileNotSupportedError();
    }
    throw invalidParams('message.parts entries must contain text or data');
  }
  if (normalized.length === 0) {
    return null;
  }
  return { parts: normalized, text: promptParts.join('\n') };
}

function optionalStringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw invalidParams(`params.message.${key} must be a string`);
  }
  return value.length > 0 ? value : undefined;
}

function parseIncomingMessage(rawMessage: Record<string, unknown>): {
  message: A2AMessage;
  text: string;
} {
  const rawRole = rawMessage.role;
  if (rawRole !== 'ROLE_USER' && rawRole !== 'user' && rawRole !== undefined) {
    throw invalidParams('params.message.role must be ROLE_USER for client messages');
  }
  const parsedParts = parseMessageParts(rawMessage.parts);
  if (parsedParts === null) {
    throw invalidParams('params.message.parts must contain at least one text or data part');
  }
  const messageId = optionalStringField(rawMessage, 'messageId') ?? randomUUID();
  const contextId = optionalStringField(rawMessage, 'contextId');
  const taskId = optionalStringField(rawMessage, 'taskId');
  const message: A2AMessage = {
    messageId,
    role: 'ROLE_USER',
    parts: parsedParts.parts,
    ...(contextId === undefined ? {} : { contextId }),
    ...(taskId === undefined ? {} : { taskId }),
    ...(isStringRecord(rawMessage.metadata) ? { metadata: rawMessage.metadata } : {}),
  };
  return { message, text: parsedParts.text };
}

export function parseSendMessageParams(params: unknown): {
  message: A2AMessage;
  text: string;
  configuration?: A2ASendMessageConfiguration;
  metadata?: Record<string, unknown>;
} {
  const root = asRecord(params, 'params');
  const rawMessage = asRecord(root.message, 'params.message');
  const { message, text } = parseIncomingMessage(rawMessage);
  const configuration = parseSendConfiguration(root.configuration);
  return {
    message,
    text,
    ...(configuration === undefined ? {} : { configuration }),
    ...(isStringRecord(root.metadata) ? { metadata: root.metadata } : {}),
  };
}

function isStringRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSendConfiguration(raw: unknown): A2ASendMessageConfiguration | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  const record = asRecord(raw, 'params.configuration');
  const configuration: A2ASendMessageConfiguration = {};
  if (record.historyLength !== undefined) {
    if (
      typeof record.historyLength !== 'number' ||
      !Number.isInteger(record.historyLength) ||
      record.historyLength < 0
    ) {
      throw invalidParams('params.configuration.historyLength must be a non-negative integer');
    }
    configuration.historyLength = record.historyLength;
  }
  if (record.returnImmediately !== undefined) {
    if (typeof record.returnImmediately !== 'boolean') {
      throw invalidParams('params.configuration.returnImmediately must be a boolean');
    }
    configuration.returnImmediately = record.returnImmediately;
  } else if (record.blocking === false) {
    // v0.3 compatibility alias.
    configuration.returnImmediately = true;
  }
  if (record.acceptedOutputModes !== undefined) {
    if (
      !Array.isArray(record.acceptedOutputModes) ||
      record.acceptedOutputModes.some((mode) => typeof mode !== 'string')
    ) {
      throw invalidParams('params.configuration.acceptedOutputModes must be a string array');
    }
    configuration.acceptedOutputModes = record.acceptedOutputModes as string[];
  }
  return configuration;
}

export function parseGetTaskParams(params: unknown): A2AGetTaskParams {
  const root = asRecord(params, 'params');
  if (typeof root.id !== 'string' || root.id.trim().length === 0) {
    throw invalidParams('params.id must be a non-empty string');
  }
  if (root.historyLength !== undefined) {
    if (
      typeof root.historyLength !== 'number' ||
      !Number.isInteger(root.historyLength) ||
      root.historyLength < 0
    ) {
      throw invalidParams('params.historyLength must be a non-negative integer');
    }
    return { id: root.id, historyLength: root.historyLength };
  }
  return { id: root.id };
}

export function parseCancelTaskParams(params: unknown): A2ACancelTaskParams {
  const root = asRecord(params, 'params');
  if (typeof root.id !== 'string' || root.id.trim().length === 0) {
    throw invalidParams('params.id must be a non-empty string');
  }
  return { id: root.id };
}

export function agentMessage(input: {
  text: string;
  contextId?: string;
  taskId?: string;
}): A2AMessage {
  return {
    messageId: randomUUID(),
    role: 'ROLE_AGENT',
    parts: [{ text: input.text }],
    ...(input.contextId === undefined ? {} : { contextId: input.contextId }),
    ...(input.taskId === undefined ? {} : { taskId: input.taskId }),
  };
}
