import { randomUUID } from 'node:crypto';
import {
  A2A_ERROR_CODES,
  type A2AListTasksParams,
  A2AProtocolError,
  type A2APushNotificationConfig,
  type A2ASubscribeToTaskParams,
  type A2ATaskState,
  asRecord,
  invalidParams,
} from './types.ts';

const VALID_TASK_STATES: ReadonlySet<string> = new Set<A2ATaskState>([
  'TASK_STATE_SUBMITTED',
  'TASK_STATE_WORKING',
  'TASK_STATE_COMPLETED',
  'TASK_STATE_FAILED',
  'TASK_STATE_CANCELED',
  'TASK_STATE_INPUT_REQUIRED',
  'TASK_STATE_REJECTED',
  'TASK_STATE_AUTH_REQUIRED',
]);

export const DEFAULT_LIST_PAGE_SIZE = 50;
export const MAX_LIST_PAGE_SIZE = 100;

function optionalRecord(value: unknown, label: string): Record<string, unknown> | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  return asRecord(value, label);
}

function optionalNonEmptyString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw invalidParams(`params.${key} must be a non-empty string`);
  }
  return value;
}

function optionalNonNegativeInteger(
  record: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = record[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw invalidParams(`params.${key} must be a non-negative integer`);
  }
  return value;
}

function parseTaskState(record: Record<string, unknown>): A2ATaskState | undefined {
  const raw = record.status ?? record.state;
  if (raw === undefined || raw === null) {
    return undefined;
  }
  let state: unknown = raw;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    state = (raw as Record<string, unknown>).state;
  }
  if (typeof state !== 'string' || !VALID_TASK_STATES.has(state)) {
    throw invalidParams('params.status/state must be a valid A2A task state');
  }
  return state as A2ATaskState;
}

export function parseListTasksParams(params: unknown): A2AListTasksParams {
  const root = optionalRecord(params, 'params') ?? {};
  const contextId = optionalNonEmptyString(root, 'contextId');
  const state = parseTaskState(root);
  const historyLength = optionalNonNegativeInteger(root, 'historyLength');
  const pageToken =
    optionalNonEmptyString(root, 'pageToken') ?? optionalNonEmptyString(root, 'cursor');
  let pageSize = DEFAULT_LIST_PAGE_SIZE;
  if (root.pageSize !== undefined && root.pageSize !== null) {
    if (
      typeof root.pageSize !== 'number' ||
      !Number.isInteger(root.pageSize) ||
      root.pageSize < 1 ||
      root.pageSize > MAX_LIST_PAGE_SIZE
    ) {
      throw invalidParams(`params.pageSize must be an integer between 1 and ${MAX_LIST_PAGE_SIZE}`);
    }
    pageSize = root.pageSize;
  }
  let includeArtifacts = true;
  if (root.includeArtifacts !== undefined && root.includeArtifacts !== null) {
    if (typeof root.includeArtifacts !== 'boolean') {
      throw invalidParams('params.includeArtifacts must be a boolean');
    }
    includeArtifacts = root.includeArtifacts;
  }
  return {
    pageSize,
    includeArtifacts,
    ...(contextId === undefined ? {} : { contextId }),
    ...(state === undefined ? {} : { state }),
    ...(pageToken === undefined ? {} : { pageToken }),
    ...(historyLength === undefined ? {} : { historyLength }),
  };
}

export function encodePageToken(offset: number): string {
  return Buffer.from(JSON.stringify({ offset }), 'utf8').toString('base64url');
}

export function decodePageToken(token: string | undefined): number {
  if (token === undefined) {
    return 0;
  }
  try {
    const decoded: unknown = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      typeof (decoded as { offset?: unknown }).offset !== 'number'
    ) {
      throw new Error('bad token');
    }
    const offset = (decoded as { offset: number }).offset;
    if (!Number.isInteger(offset) || offset < 0) {
      throw new Error('bad token');
    }
    return offset;
  } catch {
    throw invalidParams('params.pageToken is invalid');
  }
}

export function parseSubscribeToTaskParams(params: unknown): A2ASubscribeToTaskParams {
  const root = asRecord(params, 'params');
  const rawId = root.id ?? root.taskId;
  if (typeof rawId !== 'string' || rawId.trim().length === 0) {
    throw invalidParams('params.id must be a non-empty string');
  }
  const historyLength = optionalNonNegativeInteger(root, 'historyLength');
  return {
    id: rawId,
    ...(historyLength === undefined ? {} : { historyLength }),
  };
}

export interface ParsedCreatePushConfig {
  taskId: string;
  config: A2APushNotificationConfig;
}

function pushUrlOf(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw invalidParams('push notification url must be a non-empty string');
  }
  const raw = value.trim();
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw invalidParams('push notification url must be a valid http(s) URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw invalidParams('push notification url must use http or https');
  }
  if (parsed.hostname.length === 0) {
    throw invalidParams('push notification url must include a host');
  }
  return raw;
}

function optionalString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw invalidParams(`pushNotificationConfig.${key} must be a string`);
  }
  return value;
}

function optionalRecordField(
  record: Record<string, unknown>,
  key: string,
): Record<string, unknown> | undefined {
  const value = record[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw invalidParams(`pushNotificationConfig.${key} must be an object`);
  }
  return value as Record<string, unknown>;
}

function createPushTaskIdOf(
  root: Record<string, unknown>,
  nested: Record<string, unknown> | undefined,
): { taskId: string; legacyRootIdIsTaskId: boolean } {
  let rawTaskId = root.taskId ?? nested?.taskId;
  let legacyRootIdIsTaskId = false;
  if (rawTaskId === undefined && typeof root.id === 'string') {
    rawTaskId = root.id;
    legacyRootIdIsTaskId = true;
  }
  if (typeof rawTaskId !== 'string' || rawTaskId.trim().length === 0) {
    throw invalidParams('params.taskId must be a non-empty string');
  }
  return { taskId: rawTaskId, legacyRootIdIsTaskId };
}

export function parseCreatePushConfigParams(params: unknown): ParsedCreatePushConfig {
  const root = asRecord(params, 'params');
  const nested = optionalRecord(
    root.pushNotificationConfig ?? root.config,
    'params.pushNotificationConfig',
  );
  const source = nested ?? root;
  const { taskId, legacyRootIdIsTaskId } = createPushTaskIdOf(root, nested);
  const url = pushUrlOf(source.url ?? root.url);
  const rootConfigId = legacyRootIdIsTaskId ? undefined : optionalString(root, 'id');
  const id = optionalString(source, 'id') ?? rootConfigId ?? randomUUID();
  if (id.trim().length === 0) {
    throw invalidParams('pushNotificationConfig.id must be a non-empty string');
  }
  const token = optionalString(source, 'token') ?? optionalString(root, 'token');
  const authentication =
    optionalRecordField(source, 'authentication') ?? optionalRecordField(root, 'authentication');
  const metadata = optionalRecordField(source, 'metadata') ?? optionalRecordField(root, 'metadata');
  return {
    taskId,
    config: {
      id,
      taskId,
      url,
      ...(token === undefined ? {} : { token }),
      ...(authentication === undefined ? {} : { authentication }),
      ...(metadata === undefined ? {} : { metadata }),
    },
  };
}

export interface ResolvedPushConfigRef {
  taskId?: string;
  configId?: string;
  id?: string;
}

export function parsePushConfigRef(params: unknown): ResolvedPushConfigRef {
  const root = asRecord(params, 'params');
  const taskId = optionalNonEmptyString(root, 'taskId');
  const id = optionalNonEmptyString(root, 'id');
  const nested = optionalRecord(
    root.pushNotificationConfig ?? root.config,
    'params.pushNotificationConfig',
  );
  const nestedId = nested === undefined ? undefined : optionalNonEmptyString(nested, 'id');
  const configId =
    optionalNonEmptyString(root, 'pushNotificationConfigId') ??
    optionalNonEmptyString(root, 'configId') ??
    nestedId;
  if (taskId === undefined && id === undefined && configId === undefined) {
    throw invalidParams('params.taskId or params.id is required');
  }
  return {
    ...(taskId === undefined ? {} : { taskId }),
    ...(configId === undefined ? {} : { configId }),
    ...(id === undefined ? {} : { id }),
  };
}

export function parseListPushConfigsParams(params: unknown): { taskId: string } {
  const root = asRecord(params, 'params');
  const raw = root.taskId ?? root.id;
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw invalidParams('params.taskId must be a non-empty string');
  }
  return { taskId: raw };
}

export function pushConfigNotFoundError(taskId: string, configId: string): A2AProtocolError {
  return new A2AProtocolError({
    code: A2A_ERROR_CODES.pushNotificationConfigNotFound,
    message: `Push notification config not found: ${configId}`,
    reason: 'PUSH_NOTIFICATION_CONFIG_NOT_FOUND',
    metadata: { taskId, configId },
  });
}
