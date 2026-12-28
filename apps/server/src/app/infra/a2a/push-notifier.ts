import { createHmac } from 'node:crypto';
import { type A2ATaskRecord, toA2ATask } from './task-store.ts';
import type {
  A2APushNotificationConfig,
  A2AStreamResponse,
  A2ATask,
  A2ATaskArtifactUpdateEvent,
  A2ATaskStatusUpdateEvent,
} from './types.ts';

export const A2A_PUSH_SIGNATURE_HEADER = 'X-Harnesys-Signature';
export const A2A_PUSH_EVENT_HEADER = 'X-Harnesys-Event';
export const A2A_PUSH_TASK_HEADER = 'X-Harnesys-Task-Id';
export const A2A_PUSH_TIMEOUT_MS = 10_000;

export interface A2APushStatusPayload {
  kind: 'statusUpdate';
  taskId: string;
  contextId: string;
  statusUpdate: A2ATaskStatusUpdateEvent;
  task: A2ATask;
  timestamp: string;
}

export interface A2APushArtifactPayload {
  kind: 'artifactUpdate';
  taskId: string;
  contextId: string;
  artifactUpdate: A2ATaskArtifactUpdateEvent;
  task: A2ATask;
  timestamp: string;
}

export type A2APushPayload = A2APushStatusPayload | A2APushArtifactPayload;

export interface A2APushDelivery {
  config: A2APushNotificationConfig;
  payload: A2APushPayload;
  body: string;
}

export interface A2APushSender {
  send(delivery: A2APushDelivery): Promise<void>;
}

export function signA2APushBody(token: string, body: string): string {
  return createHmac('sha256', token).update(body, 'utf8').digest('hex');
}

export function buildA2APushPayload(
  task: A2ATaskRecord,
  event: A2AStreamResponse,
): A2APushPayload | null {
  if ('statusUpdate' in event) {
    return {
      kind: 'statusUpdate',
      taskId: task.id,
      contextId: task.contextId,
      statusUpdate: event.statusUpdate,
      task: toA2ATask(task),
      timestamp: event.statusUpdate.status.timestamp ?? task.updatedAt,
    };
  }
  if ('artifactUpdate' in event && event.artifactUpdate.lastChunk === true) {
    return {
      kind: 'artifactUpdate',
      taskId: task.id,
      contextId: task.contextId,
      artifactUpdate: event.artifactUpdate,
      task: toA2ATask(task),
      timestamp: task.updatedAt,
    };
  }
  return null;
}

export function buildA2APushDelivery(
  config: A2APushNotificationConfig,
  payload: A2APushPayload,
): A2APushDelivery {
  return {
    config,
    payload,
    body: JSON.stringify(payload),
  };
}

export function a2aPushHeaders(delivery: A2APushDelivery): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    [A2A_PUSH_EVENT_HEADER]: delivery.payload.kind,
    [A2A_PUSH_TASK_HEADER]: delivery.payload.taskId,
  };
  const token = delivery.config.token;
  if (token !== undefined) {
    headers.Authorization = `Bearer ${token}`;
    headers[A2A_PUSH_SIGNATURE_HEADER] = `sha256=${signA2APushBody(token, delivery.body)}`;
  }
  return headers;
}

export class A2AWebhookSender implements A2APushSender {
  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly timeoutMs: number = A2A_PUSH_TIMEOUT_MS,
  ) {}

  async send(delivery: A2APushDelivery): Promise<void> {
    const response = await this.fetchImpl(delivery.config.url, {
      method: 'POST',
      headers: a2aPushHeaders(delivery),
      body: delivery.body,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    try {
      await response.body?.cancel();
    } catch {
      // response body cleanup is best-effort
    }
  }
}
