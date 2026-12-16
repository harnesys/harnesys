import { buildPushPayload } from '@block65/webcrypto-web-push';
import { Inject, Injectable, Logger } from '@harnesys/brix';
import { validatePushEndpoint } from '../../domain/notifications/push-endpoint.ts';
import {
  isValidPushSubscriptionAuth,
  isValidPushSubscriptionKeys,
  isValidPushSubscriptionP256dhKey,
} from '../../domain/notifications/push-keys.ts';
import {
  isVapidPushRejection,
  isWithinProviderPayloadLimit,
  PUSH_SEND_REASON_INVALID_ENDPOINT,
  PUSH_SEND_REASON_INVALID_SUBSCRIPTION,
  PUSH_SEND_REASON_NETWORK,
  PUSH_SEND_REASON_PAYLOAD_TOO_LARGE,
  PUSH_SEND_REASON_TIMEOUT,
  PUSH_SEND_REASON_VAPID_CONFIG,
  PUSH_SEND_REASON_VAPID_UNAVAILABLE,
} from '../../domain/notifications/push-payload.ts';
import type {
  PushDeliveryPayload,
  PushSendResult,
} from '../../domain/notifications/push-sender.port.ts';
import { PushSenderPort } from '../../domain/notifications/push-sender.port.ts';
import type { PushSubscriptionRecord } from '../../domain/notifications/push-subscription.ts';
import { PushVapidKeyManager, type PushVapidKeys } from './push-vapid-key-manager.ts';

export const PUSH_FETCH_TIMEOUT_MS = 10_000;
const PUSH_LOG_SNIPPET_CHARS = 200;

interface PushHttpRequest {
  method: string;
  headers: Record<string, string>;
  body: Uint8Array<ArrayBuffer>;
}

type BuildOutcome =
  | { ok: true; request: PushHttpRequest }
  | { ok: false; result: PushSendResult; error: string };

type DispatchOutcome =
  | { kind: 'response'; response: Response }
  | { kind: 'error'; reason: string; error: string };

@Injectable()
export class PushSenderAdapter extends PushSenderPort {
  private readonly log: Logger;

  constructor(
    private readonly vapidKeys: PushVapidKeyManager,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.log = logger.child('push-sender');
  }

  override vapidPublicKey(): string {
    return this.vapidKeys.resolvedKeys().publicKey;
  }

  override async send(
    subscription: PushSubscriptionRecord,
    payload: PushDeliveryPayload,
  ): Promise<PushSendResult> {
    const endpoint = validatePushEndpoint(subscription.endpoint);
    if (!endpoint.ok) {
      this.log.warn(
        { subscriptionId: subscription.id, code: endpoint.code },
        'web push endpoint rejected before fetch',
      );
      return failure(PUSH_SEND_REASON_INVALID_ENDPOINT);
    }
    const invalidReason = invalidPushRequestReason(subscription, payload);
    if (invalidReason !== null) {
      this.log.warn(
        { subscriptionId: subscription.id, reason: invalidReason },
        'web push request rejected before fetch',
      );
      return failure(invalidReason);
    }
    const built = await this.buildRequest(subscription, payload);
    if (!built.ok) {
      this.log.warn(
        {
          subscriptionId: subscription.id,
          reason: invalidReasonOf(built.result),
          error: built.error,
        },
        'web push payload build failed',
      );
      return built.result;
    }
    const dispatched = await this.dispatch(endpoint.url, built.request);
    if (dispatched.kind === 'error') {
      this.log.warn(
        {
          subscriptionId: subscription.id,
          endpointHost: endpoint.url.hostname,
          reason: dispatched.reason,
          error: dispatched.error,
        },
        'web push request failed',
      );
      return { outcome: 'failed', retryable: true, reason: dispatched.reason };
    }
    const snippet = await readResponseSnippet(dispatched.response);
    const result = classifyPushResponse(dispatched.response.status);
    this.logResponse(subscription, endpoint.url, dispatched.response.status, snippet, result);
    return result;
  }

  private async buildRequest(
    subscription: PushSubscriptionRecord,
    payload: PushDeliveryPayload,
  ): Promise<BuildOutcome> {
    let keys: PushVapidKeys;
    try {
      keys = await this.vapidKeys.resolve();
    } catch (error) {
      return {
        ok: false,
        result: failure(PUSH_SEND_REASON_VAPID_UNAVAILABLE),
        error: error instanceof Error ? error.message : String(error),
      };
    }
    try {
      const built = await buildPushPayload(
        {
          data: {
            title: payload.title,
            body: payload.body,
            tag: payload.tag,
            data: {
              notificationId: payload.data.notificationId,
              orgId: payload.data.orgId,
              kind: payload.data.kind,
              sourceKind: payload.data.sourceKind,
              sourceId: payload.data.sourceId,
              url: payload.data.url,
              unread: payload.data.unread,
            },
          },
          options: { ttl: 86_400, urgency: 'normal' },
        },
        {
          endpoint: subscription.endpoint,
          expirationTime: subscription.expirationTime,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        },
        {
          subject: keys.subject,
          publicKey: keys.publicKey,
          privateKey: keys.privateKey,
        },
      );
      return {
        ok: true,
        request: {
          method: built.method,
          headers: normalizeHeaders(built.headers),
          body: built.body,
        },
      };
    } catch (error) {
      const subscriptionKeysValid =
        isValidPushSubscriptionAuth(subscription.auth) &&
        (await isValidPushSubscriptionP256dhKey(subscription.p256dh));
      return {
        ok: false,
        result: failure(
          subscriptionKeysValid
            ? PUSH_SEND_REASON_VAPID_CONFIG
            : PUSH_SEND_REASON_INVALID_SUBSCRIPTION,
        ),
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async dispatch(endpoint: URL, request: PushHttpRequest): Promise<DispatchOutcome> {
    try {
      const response = await fetch(endpoint, {
        method: request.method,
        headers: request.headers,
        body: request.body,
        redirect: 'manual',
        signal: AbortSignal.timeout(PUSH_FETCH_TIMEOUT_MS),
      });
      return { kind: 'response', response };
    } catch (error) {
      const timedOut =
        error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      return {
        kind: 'error',
        reason: timedOut ? PUSH_SEND_REASON_TIMEOUT : PUSH_SEND_REASON_NETWORK,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private logResponse(
    subscription: PushSubscriptionRecord,
    endpoint: URL,
    status: number,
    snippet: string,
    result: PushSendResult,
  ): void {
    if (result.outcome === 'sent') {
      this.log.debug(
        { subscriptionId: subscription.id, statusCode: status, snippet },
        'web push sent',
      );
      return;
    }
    const vapidRejected = isVapidPushRejection(
      status,
      result.outcome === 'failed' ? result.reason : undefined,
    );
    this.log.warn(
      {
        subscriptionId: subscription.id,
        endpointHost: endpoint.hostname,
        statusCode: status,
        snippet,
        reason: result.outcome === 'failed' ? (result.reason ?? null) : 'expired',
      },
      vapidRejected
        ? 'web push VAPID credentials rejected; check HARNESYS_VAPID_SUBJECT/PUBLIC_KEY/PRIVATE_KEY and PUBLIC_URL'
        : 'web push rejected',
    );
  }
}

export function classifyPushResponse(status: number): PushSendResult {
  if (status >= 200 && status < 300) {
    return { outcome: 'sent', retryable: false };
  }
  if (status === 404 || status === 410) {
    return { outcome: 'expired', retryable: false };
  }
  if (status === 429 || status >= 500) {
    return { outcome: 'failed', retryable: true, statusCode: status, reason: `http_${status}` };
  }
  return { outcome: 'failed', retryable: false, statusCode: status, reason: `http_${status}` };
}

function invalidPushRequestReason(
  subscription: PushSubscriptionRecord,
  payload: PushDeliveryPayload,
): string | null {
  if (!isWithinProviderPayloadLimit(payload)) {
    return PUSH_SEND_REASON_PAYLOAD_TOO_LARGE;
  }
  if (!isValidPushSubscriptionKeys(subscription.p256dh, subscription.auth)) {
    return PUSH_SEND_REASON_INVALID_SUBSCRIPTION;
  }
  return null;
}

function failure(reason: string): PushSendResult {
  return { outcome: 'failed', retryable: false, reason };
}

function invalidReasonOf(result: PushSendResult): string | null {
  return result.outcome === 'failed' ? (result.reason ?? null) : null;
}

function normalizeHeaders(headers: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === 'string') {
      out[key] = value;
    }
  }
  return out;
}

async function readResponseSnippet(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.slice(0, PUSH_LOG_SNIPPET_CHARS);
  } catch {
    return '';
  }
}
