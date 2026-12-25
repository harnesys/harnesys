import type { NotificationDeliverySnapshot } from './notification-delivery.ts';
import type { PushDeliveryPayload } from './push-sender.port.ts';

export const PUSH_PAYLOAD_MAX_BYTES = 3500;
export const PUSH_PROVIDER_PAYLOAD_MAX_BYTES = 3993;
export const PUSH_TITLE_MAX_CHARS = 120;
export const PUSH_BODY_MAX_CHARS = 400;
export const PUSH_TAG_PREFIX = 'harnesys-notification-';

export const PUSH_SEND_REASON_INVALID_SUBSCRIPTION = 'invalid_subscription';
export const PUSH_SEND_REASON_INVALID_ENDPOINT = 'invalid_endpoint';
export const PUSH_SEND_REASON_PAYLOAD_TOO_LARGE = 'payload_too_large';
export const PUSH_SEND_REASON_TIMEOUT = 'timeout';
export const PUSH_SEND_REASON_NETWORK = 'network';
export const PUSH_SEND_REASON_VAPID_UNAVAILABLE = 'vapid_unavailable';
export const PUSH_SEND_REASON_VAPID_CONFIG = 'vapid_config';

export function isPrunablePushFailureReason(reason: string | undefined): boolean {
  return (
    reason === PUSH_SEND_REASON_INVALID_SUBSCRIPTION || reason === PUSH_SEND_REASON_INVALID_ENDPOINT
  );
}

export function isVapidPushRejection(
  statusCode: number | undefined,
  reason: string | undefined,
): boolean {
  return (
    statusCode === 401 ||
    statusCode === 403 ||
    reason === PUSH_SEND_REASON_VAPID_CONFIG ||
    reason === PUSH_SEND_REASON_VAPID_UNAVAILABLE
  );
}

export interface PushPayloadSource {
  snapshot: NotificationDeliverySnapshot;
  unread: number;
}

export function buildPushDeliveryPayload(source: PushPayloadSource): PushDeliveryPayload {
  const { snapshot } = source;
  const rawTitle = snapshot.title.trim() === '' ? 'Harnesys' : snapshot.title.trim();
  let title = truncateChars(rawTitle, PUSH_TITLE_MAX_CHARS);
  let body = truncateChars(snapshot.text.trim(), PUSH_BODY_MAX_CHARS);
  let sourceId = snapshot.sourceId;
  const url = notificationUrl(snapshot);
  const tag = `${PUSH_TAG_PREFIX}${snapshot.notificationId}`;
  const payloadOf = (
    currentTitle: string,
    currentBody: string,
    currentSourceId: string | null,
  ): PushDeliveryPayload => ({
    title: currentTitle,
    body: currentBody,
    tag,
    data: {
      notificationId: snapshot.notificationId,
      orgId: snapshot.orgId,
      kind: snapshot.kind,
      sourceKind: snapshot.sourceKind,
      sourceId: currentSourceId,
      url,
      unread: source.unread,
    },
  });
  let payload = payloadOf(title, body, sourceId);
  if (payloadByteLength(payload) <= PUSH_PAYLOAD_MAX_BYTES) {
    return payload;
  }
  body = fitText(
    body,
    PUSH_BODY_MAX_CHARS,
    (candidate) =>
      payloadByteLength(payloadOf(title, candidate, sourceId)) <= PUSH_PAYLOAD_MAX_BYTES,
  );
  payload = payloadOf(title, body, sourceId);
  if (payloadByteLength(payload) <= PUSH_PAYLOAD_MAX_BYTES) {
    return payload;
  }
  title = fitText(
    title,
    PUSH_TITLE_MAX_CHARS,
    (candidate) =>
      payloadByteLength(payloadOf(candidate, body, sourceId)) <= PUSH_PAYLOAD_MAX_BYTES,
  );
  payload = payloadOf(title, body, sourceId);
  if (payloadByteLength(payload) <= PUSH_PAYLOAD_MAX_BYTES || sourceId === null) {
    return payload;
  }
  sourceId = fitSourceId(sourceId, title, body, payloadOf);
  return payloadOf(title, body, sourceId);
}

export function payloadByteLength(payload: PushDeliveryPayload): number {
  return new TextEncoder().encode(JSON.stringify(payload)).byteLength;
}

export function isWithinProviderPayloadLimit(payload: PushDeliveryPayload): boolean {
  return payloadByteLength(payload) <= PUSH_PROVIDER_PAYLOAD_MAX_BYTES;
}

function fitText(value: string, maxChars: number, fits: (candidate: string) => boolean): string {
  const chars = Array.from(value);
  const capped = chars.length <= maxChars ? chars : chars.slice(0, maxChars);
  const candidate = capped.join('');
  if (fits(candidate)) {
    return candidate;
  }
  let low = 0;
  let high = capped.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(capped.slice(0, mid).join(''))) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return capped.slice(0, low).join('');
}

function fitSourceId(
  sourceId: string,
  title: string,
  body: string,
  payloadOf: (
    currentTitle: string,
    currentBody: string,
    currentSourceId: string | null,
  ) => PushDeliveryPayload,
): string {
  const chars = Array.from(sourceId);
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = chars.slice(0, mid).join('');
    if (payloadByteLength(payloadOf(title, body, candidate)) <= PUSH_PAYLOAD_MAX_BYTES) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return chars.slice(0, low).join('');
}

function notificationUrl(snapshot: NotificationDeliverySnapshot): string {
  if (snapshot.sourceKind === 'feed') {
    const href = snapshot.fields.find((field) => field.href?.startsWith('/'))?.href;
    if (href !== undefined) {
      return href;
    }
  }
  return `/o/${snapshot.orgId}/`;
}

function truncateChars(value: string, maxChars: number): string {
  const chars = Array.from(value);
  return chars.length <= maxChars ? value : chars.slice(0, maxChars).join('');
}
