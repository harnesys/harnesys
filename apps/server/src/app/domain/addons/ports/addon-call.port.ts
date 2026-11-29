import type { NotificationField } from '@harnesys/contracts';
import type { JsonObject, RouteHandleResult, RouteRequest, TransportMessage } from '@harnesys/sdk';

export interface AddonCallOptions {
  timeoutMs?: number | null;
  signal?: AbortSignal;
  principal?: { type: 'agent' | 'user' | 'system'; id?: string };
  agentId?: string;
  threadId?: string;
  runId?: string;
}

export interface ToolCallParams {
  pack: string;
  tool: string;
  input: JsonObject;
}

export interface ToolCallResult {
  output: unknown;
}

export interface RouteCallParams {
  routeId: string;
  request: RouteRequest;
}

export interface TriggerStartParams {
  instanceId: string;
  kind: string;
  label?: string;
  config: JsonObject;
  target?: unknown;
  instructions?: string;
}

export type TriggerStopReason = 'paused' | 'removed';

export interface TriggerStopParams {
  instanceId: string;
  reason?: TriggerStopReason;
}

export interface TriggerActionParams {
  instanceId: string;
  kind: string;
  action: string;
  input?: unknown;
}

export interface HookDeliverParams {
  hookId: string;
  event: JsonObject;
}

export type SourceRequestMethod =
  | 'source.list'
  | 'source.stat'
  | 'source.download'
  | 'source.upload'
  | 'source.mkdir'
  | 'source.remove'
  | 'source.export';

export abstract class AddonCallPort {
  abstract callTool(
    orgId: string,
    addonId: string,
    params: ToolCallParams,
    opts?: AddonCallOptions,
  ): Promise<ToolCallResult>;

  abstract callRoute(
    orgId: string,
    addonId: string,
    params: RouteCallParams,
    opts?: AddonCallOptions,
  ): Promise<RouteHandleResult>;

  abstract triggerStart(
    orgId: string,
    addonId: string,
    params: TriggerStartParams,
    opts?: AddonCallOptions,
  ): Promise<void>;

  abstract triggerStop(
    orgId: string,
    addonId: string,
    params: TriggerStopParams,
    opts?: AddonCallOptions,
  ): Promise<void>;

  abstract triggerAction(
    orgId: string,
    addonId: string,
    params: TriggerActionParams,
    opts?: AddonCallOptions,
  ): Promise<unknown>;

  abstract jobRun(
    orgId: string,
    addonId: string,
    params: { jobId: string },
    opts?: AddonCallOptions,
  ): Promise<void>;

  abstract workerStart(
    orgId: string,
    addonId: string,
    params: { workerId: string },
    opts?: AddonCallOptions,
  ): Promise<void>;

  abstract workerStop(
    orgId: string,
    addonId: string,
    params: { workerId: string },
    opts?: AddonCallOptions,
  ): Promise<void>;

  abstract hookDeliver(
    orgId: string,
    addonId: string,
    params: HookDeliverParams,
    opts?: AddonCallOptions,
  ): Promise<void>;

  abstract transportSend(
    orgId: string,
    addonId: string,
    message: TransportMessage,
    opts?: AddonCallOptions,
  ): Promise<{ messageId?: string }>;

  abstract transportEdit(
    orgId: string,
    addonId: string,
    params: { messageId: string; message: TransportMessage },
    opts?: AddonCallOptions,
  ): Promise<void>;

  abstract transportTyping(
    orgId: string,
    addonId: string,
    params: { channel: string; on: boolean },
    opts?: AddonCallOptions,
  ): Promise<void>;

  abstract sourceRequest(
    orgId: string,
    addonId: string,
    method: SourceRequestMethod,
    params: JsonObject,
    opts?: AddonCallOptions,
  ): Promise<JsonObject>;

  abstract notificationDeliver(
    orgId: string,
    addonId: string,
    params: NotificationDeliverParams,
    opts?: AddonCallOptions,
  ): Promise<void>;
}

export interface NotificationDeliverParams {
  channelKind: string;
  recipient: Record<string, string>;
  title: string;
  text: string;
  fields: NotificationField[];
  event: { name: string; occurredAt: string };
  instanceId: string;
}
