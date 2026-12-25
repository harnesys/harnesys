import { describe, expect, test } from 'bun:test';
import type { FieldSpec } from '@harnesys/contracts';
import type { NotificationDeliverySnapshot } from '../../domain/notifications/notification-delivery.ts';
import {
  isAllowedPushEndpoint,
  validatePushEndpoint,
} from '../../domain/notifications/push-endpoint.ts';
import { isValidPushSubscriptionP256dhKey } from '../../domain/notifications/push-keys.ts';
import {
  buildPushDeliveryPayload,
  isPrunablePushFailureReason,
  isVapidPushRejection,
  isWithinProviderPayloadLimit,
  PUSH_BODY_MAX_CHARS,
  PUSH_PAYLOAD_MAX_BYTES,
  PUSH_PROVIDER_PAYLOAD_MAX_BYTES,
  PUSH_TAG_PREFIX,
  PUSH_TITLE_MAX_CHARS,
  payloadByteLength,
} from '../../domain/notifications/push-payload.ts';
import { normalizeUserDeliveryConfig } from '../../domain/notifications/user-delivery-config.ts';
import { classifyPushResponse } from './push-sender.adapter.ts';

function snapshotOf(
  overrides?: Partial<NotificationDeliverySnapshot>,
): NotificationDeliverySnapshot {
  return {
    orgId: 'org-1',
    notificationId: 'notif-1',
    actorId: 'actor-1',
    title: 'Assigned to you',
    text: 'Open the issue',
    fields: [{ label: 'Issue', value: 'HAR-1' }],
    kind: 'assignment',
    sourceKind: 'issue',
    sourceId: 'issue-1',
    instanceId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...(overrides ?? {}),
  };
}

describe('push endpoint validation golden', () => {
  test('allows HTTPS endpoints on known browser push services', () => {
    for (const endpoint of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://push.services.mozilla.com/abc',
      'https://web.push.apple.com/abc',
      'https://updates.push.services.mozilla.com/abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ]) {
      expect(validatePushEndpoint(endpoint).ok).toBe(true);
    }
  });

  test('rejects non-HTTPS, credentials, custom ports, unknown hosts and oversized URLs', () => {
    expect(validatePushEndpoint('http://fcm.googleapis.com/x')).toMatchObject({
      ok: false,
      code: 'https_required',
    });
    expect(validatePushEndpoint('https://user:pass@fcm.googleapis.com/x')).toMatchObject({
      ok: false,
      code: 'credentials_forbidden',
    });
    expect(validatePushEndpoint('https://fcm.googleapis.com/x#fragment')).toMatchObject({
      ok: false,
      code: 'fragment_forbidden',
    });
    expect(validatePushEndpoint('https://fcm.googleapis.com:8443/x')).toMatchObject({
      ok: false,
      code: 'port_forbidden',
    });
    expect(validatePushEndpoint('https://evil.example.com/x')).toMatchObject({
      ok: false,
      code: 'host_not_allowed',
    });
    expect(validatePushEndpoint('')).toMatchObject({ ok: false, code: 'invalid_url' });
    expect(validatePushEndpoint('not a url')).toMatchObject({ ok: false, code: 'invalid_url' });
    expect(isAllowedPushEndpoint(`https://fcm.googleapis.com/${'a'.repeat(2100)}`)).toBe(false);
    expect(isAllowedPushEndpoint('https://fcm.googleapis.com/x')).toBe(true);
  });
});

describe('push payload golden', () => {
  test('builds tag, data and caps title/body length while staying under the byte budget', () => {
    const payload = buildPushDeliveryPayload({
      snapshot: snapshotOf({
        title: 'T'.repeat(300),
        text: 'B'.repeat(1000),
      }),
      unread: 7,
    });
    expect(Array.from(payload.title).length).toBeLessThanOrEqual(PUSH_TITLE_MAX_CHARS);
    expect(Array.from(payload.body).length).toBeLessThanOrEqual(PUSH_BODY_MAX_CHARS);
    expect(payload.tag).toBe(`${PUSH_TAG_PREFIX}notif-1`);
    expect(payload.data).toEqual({
      notificationId: 'notif-1',
      orgId: 'org-1',
      kind: 'assignment',
      sourceKind: 'issue',
      sourceId: 'issue-1',
      url: '/o/org-1/',
      unread: 7,
    });
    expect(payloadByteLength(payload)).toBeLessThanOrEqual(PUSH_PAYLOAD_MAX_BYTES);
    expect(isWithinProviderPayloadLimit(payload)).toBe(true);
  });

  test('uses the first relative field link as the push URL for feed notifications', () => {
    const payload = buildPushDeliveryPayload({
      snapshot: snapshotOf({
        kind: 'feed',
        sourceKind: 'feed',
        sourceId: 'entry-1',
        fields: [
          { label: 'Feed', value: 'Reports', href: '/o/org-1/feed/feed-1' },
          { label: 'Other', value: 'x', href: 'https://example.com' },
        ],
      }),
      unread: 3,
    });
    expect(payload.data.url).toBe('/o/org-1/feed/feed-1');
  });

  test('trims oversized unicode snapshots to the UTF-8 JSON budget', () => {
    const payload = buildPushDeliveryPayload({
      snapshot: snapshotOf({
        title: '🔥'.repeat(500),
        text: '💥'.repeat(1500),
        sourceId: 'i'.repeat(10_000),
      }),
      unread: 12,
    });
    expect(payloadByteLength(payload)).toBeLessThanOrEqual(PUSH_PAYLOAD_MAX_BYTES);
    expect(Array.from(payload.title).length).toBeLessThanOrEqual(PUSH_TITLE_MAX_CHARS);
    expect(Array.from(payload.body).length).toBeLessThanOrEqual(PUSH_BODY_MAX_CHARS);
    expect(payload.data.sourceId?.length ?? 0).toBeLessThan(10_000);
  });

  test('distinguishes prunable subscription failures from VAPID configuration failures', () => {
    expect(isPrunablePushFailureReason('invalid_subscription')).toBe(true);
    expect(isPrunablePushFailureReason('invalid_endpoint')).toBe(true);
    expect(isPrunablePushFailureReason('vapid_config')).toBe(false);
    expect(isPrunablePushFailureReason('vapid_unavailable')).toBe(false);
    expect(isPrunablePushFailureReason('http_401')).toBe(false);
    expect(isVapidPushRejection(401, 'http_401')).toBe(true);
    expect(isVapidPushRejection(403, 'http_403')).toBe(true);
    expect(isVapidPushRejection(undefined, 'vapid_config')).toBe(true);
    expect(isVapidPushRejection(undefined, 'vapid_unavailable')).toBe(true);
    expect(isVapidPushRejection(410, undefined)).toBe(false);
  });

  test('validates subscription p256dh as a P-256 curve point', async () => {
    const keyPair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ])) as CryptoKeyPair;
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey));
    expect(await isValidPushSubscriptionP256dhKey(Buffer.from(raw).toString('base64url'))).toBe(
      true,
    );
    expect(await isValidPushSubscriptionP256dhKey(Buffer.alloc(65, 4).toString('base64url'))).toBe(
      false,
    );
  });

  test('provider limit is 3993 bytes and larger payloads are rejected', () => {
    expect(PUSH_PROVIDER_PAYLOAD_MAX_BYTES).toBe(3993);
    expect(PUSH_PAYLOAD_MAX_BYTES).toBeLessThan(PUSH_PROVIDER_PAYLOAD_MAX_BYTES);
    const oversized = {
      title: 'x',
      body: 'y'.repeat(4100),
      tag: 'tag',
      data: {
        notificationId: 'n',
        orgId: 'o',
        kind: 'assignment' as const,
        sourceKind: 'issue' as const,
        sourceId: 'i',
        url: '/o/o/',
        unread: 1,
      },
    };
    expect(isWithinProviderPayloadLimit(oversized)).toBe(false);
  });

  test('maps push service HTTP responses to sent/expired/retryable failures', () => {
    expect(classifyPushResponse(200)).toEqual({ outcome: 'sent', retryable: false });
    expect(classifyPushResponse(201)).toEqual({ outcome: 'sent', retryable: false });
    expect(classifyPushResponse(404)).toEqual({ outcome: 'expired', retryable: false });
    expect(classifyPushResponse(410)).toEqual({ outcome: 'expired', retryable: false });
    for (const status of [400, 401, 403, 413]) {
      expect(classifyPushResponse(status)).toMatchObject({
        outcome: 'failed',
        retryable: false,
        statusCode: status,
      });
    }
    for (const status of [429, 500, 503]) {
      expect(classifyPushResponse(status)).toMatchObject({
        outcome: 'failed',
        retryable: true,
        statusCode: status,
      });
    }
  });
});

describe('user delivery config normalization golden', () => {
  const fields: FieldSpec[] = [
    { key: 'chatId', label: 'Chat id', type: 'text', required: true },
    {
      key: 'format',
      label: 'Format',
      type: 'select',
      required: false,
      default: 'markdown',
      options: [
        { value: 'markdown', label: 'Markdown' },
        { value: 'plain', label: 'Plain' },
      ],
    },
    { key: 'retries', label: 'Retries', type: 'number', required: false },
    { key: 'urgent', label: 'Urgent', type: 'boolean', required: false },
  ];

  test('normalizes scalar values, applies defaults and rejects unknown keys', () => {
    const valid = normalizeUserDeliveryConfig(fields, {
      chatId: '  42  ',
      retries: 3,
      urgent: 'TRUE',
    });
    expect(valid).toEqual({
      issues: [],
      value: {
        chatId: '42',
        format: 'markdown',
        retries: '3',
        urgent: 'true',
      },
    });
    const unknown = normalizeUserDeliveryConfig(fields, { chatId: '42', extra: 'x' });
    expect(unknown.issues).toContainEqual({
      key: 'extra',
      message: 'unknown config field "extra"',
    });
  });

  test('rejects missing required fields, invalid options and disallowed field types', () => {
    const missing = normalizeUserDeliveryConfig(fields, {});
    expect(missing.issues).toContainEqual({
      key: 'chatId',
      message: 'field "chatId" is required',
    });
    const badOption = normalizeUserDeliveryConfig(fields, {
      chatId: '42',
      format: 'html',
    });
    expect(badOption.issues).toContainEqual({
      key: 'format',
      message: 'value for field "format" is not an allowed option',
    });
    const disallowed = normalizeUserDeliveryConfig(
      [{ key: 'token', label: 'Token', type: 'secret', required: true }],
      { token: 'secret' },
    );
    expect(disallowed.issues).toContainEqual({
      key: 'token',
      message: 'field "token" cannot use type "secret"',
    });
  });
});
