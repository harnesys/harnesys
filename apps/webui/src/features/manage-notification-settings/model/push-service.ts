import {
  NOTIFICATION_PUSH_CHANNEL,
  type NotificationSettingsResponse,
  type RegisterPushSubscriptionBody,
} from '@harnesys/contracts';
import {
  isAndroidLike,
  isIosLike,
  isStandaloneDisplay,
  isTauriShell,
} from '@/features/pwa/model/pwa';
import {
  registerPushSubscription,
  unregisterPushSubscription,
} from '@/shared/api/notification-settings';
import {
  clearPendingPushSubscription,
  listOrgPushRecords,
  type OrgPushRecord,
  readOrgPushRecord,
  readPendingPushSubscription,
  saveOrgPushDisabled,
  saveOrgPushRegistration,
} from './push-registration-store';

export {
  clearPendingPushSubscription,
  readPendingPushSubscription,
} from './push-registration-store';

export type BrowserPushAvailability =
  | 'available'
  | 'insecure'
  | 'unsupported'
  | 'ios-install'
  | 'development';

export type PushPermission = NotificationPermission | 'unsupported';

export interface BrowserPushState {
  availability: BrowserPushAvailability;
  permission: PushPermission;
  endpoint: string | null;
}

export function detectBrowserPushAvailability(): BrowserPushAvailability {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'unsupported';
  }
  if (isTauriShell()) {
    return 'unsupported';
  }
  if (!window.isSecureContext) {
    return 'insecure';
  }
  if (
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    return 'unsupported';
  }
  if (isIosLike() && !isStandaloneDisplay()) {
    return 'ios-install';
  }
  if (!import.meta.env.PROD) {
    return 'development';
  }
  return 'available';
}

export async function getBrowserPushState(): Promise<BrowserPushState> {
  const availability = detectBrowserPushAvailability();
  const permission: PushPermission =
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  if (availability !== 'available') {
    return { availability, permission, endpoint: null };
  }
  const subscription = await getLocalPushSubscription();
  return { availability, permission, endpoint: subscription?.endpoint ?? null };
}

export async function getLocalPushSubscription(): Promise<PushSubscription | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    if (!registration) {
      return null;
    }
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function enableBrowserPush(orgId: string, vapidPublicKey: string): Promise<void> {
  if (detectBrowserPushAvailability() !== 'available') {
    throw new Error(availabilityMessage());
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Notifications are blocked for this site. Allow them in the browser site settings and try again.'
        : 'Notification permission was not granted.',
    );
  }
  const registration = await navigator.serviceWorker.ready;
  const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !matchesApplicationServerKey(subscription, applicationServerKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
  }
  const json = subscription.toJSON();
  const response = await registerPushSubscription(orgId, pushSubscriptionBody(json));
  await saveOrgPushRegistration(orgId, json, response.rotateToken);
}

export async function disableBrowserPush(orgId: string): Promise<void> {
  const subscription = await getLocalPushSubscription();
  const pending = await readPendingPushSubscription();
  const endpoint = subscription?.endpoint ?? pending?.subscription.endpoint ?? null;
  if (endpoint) {
    await unregisterPushSubscription(orgId, { endpoint });
  }
  await saveOrgPushDisabled(orgId);
  if (pending && pending.subscription.endpoint === endpoint) {
    await clearPendingPushSubscription();
  }
  if (!subscription) {
    return;
  }
  const remaining = await listOrgPushRecords();
  if (remaining.every((record) => record.state === 'disabled')) {
    await subscription.unsubscribe();
  }
}

export async function removePushDevice(orgId: string, endpoint: string): Promise<void> {
  await unregisterPushSubscription(orgId, { endpoint });
  const subscription = await getLocalPushSubscription();
  const record = await readOrgPushRecord(orgId);
  if (subscription?.endpoint === endpoint || orgRecordEndpoint(record) === endpoint) {
    await saveOrgPushDisabled(orgId);
  }
  if (subscription && subscription.endpoint === endpoint) {
    const remaining = await listOrgPushRecords();
    if (remaining.every((item) => item.state === 'disabled')) {
      await subscription.unsubscribe();
    }
  }
  const pending = await readPendingPushSubscription();
  if (pending?.subscription.endpoint === endpoint) {
    await clearPendingPushSubscription();
  }
}

function orgRecordEndpoint(record: OrgPushRecord | null): string | null {
  if (record === null || record.state === 'disabled') {
    return null;
  }
  if (record.state === 'registered') {
    return record.endpoint;
  }
  return record.subscription.endpoint ?? null;
}

export async function reconcilePushSubscription(
  orgId: string,
  settings: NotificationSettingsResponse,
): Promise<void> {
  if (detectBrowserPushAvailability() !== 'available') {
    return;
  }
  const channel = settings.channels.find((item) => item.kind === NOTIFICATION_PUSH_CHANNEL);
  if (!channel || channel.enabledKinds.length === 0) {
    return;
  }
  const local = await getLocalPushSubscription();
  const pending = await readPendingPushSubscription();
  if (!local && !pending) {
    return;
  }
  const record = await readOrgPushRecord(orgId);
  if (record?.state === 'disabled') {
    return;
  }
  let pendingRecord = pending;
  if (local && pendingRecord && pendingRecord.subscription.endpoint !== local.endpoint) {
    await clearPendingPushSubscription();
    pendingRecord = null;
  }
  const localJson = local ? local.toJSON() : null;
  const json = localJson ?? pendingRecord?.subscription ?? null;
  if (!json?.endpoint) {
    if (pendingRecord) {
      await clearPendingPushSubscription();
    }
    return;
  }
  if (record?.state === 'reconcile') {
    await registerPushSubscriptionAndSave(orgId, json);
    await clearPendingIfMatching(pendingRecord, json);
    return;
  }
  if (record?.state === 'registered') {
    const stale =
      record.endpoint !== json.endpoint ||
      record.rotateToken.length === 0 ||
      !sameSubscription(record.subscription, json);
    if (stale) {
      await registerPushSubscriptionAndSave(orgId, json);
    }
    await clearPendingIfMatching(pendingRecord, json);
    return;
  }
  if (pendingRecord) {
    await registerPushSubscriptionAndSave(orgId, pendingRecord.subscription);
    await clearPendingIfMatching(pendingRecord, pendingRecord.subscription);
    return;
  }
  if (localJson && settings.push.devices.some((device) => device.endpoint === localJson.endpoint)) {
    await registerPushSubscriptionAndSave(orgId, localJson);
  }
}

async function registerPushSubscriptionAndSave(
  orgId: string,
  json: PushSubscriptionJSON,
): Promise<void> {
  const response = await registerPushSubscription(orgId, pushSubscriptionBody(json));
  await saveOrgPushRegistration(orgId, json, response.rotateToken);
}

async function clearPendingIfMatching(
  pending: { subscription: PushSubscriptionJSON } | null,
  json: PushSubscriptionJSON,
): Promise<void> {
  if (pending && pending.subscription.endpoint === json.endpoint) {
    await clearPendingPushSubscription();
  }
}

function sameSubscription(left: PushSubscriptionJSON, right: PushSubscriptionJSON): boolean {
  return (
    left.endpoint === right.endpoint &&
    (left.expirationTime ?? null) === (right.expirationTime ?? null) &&
    left.keys?.p256dh === right.keys?.p256dh &&
    left.keys?.auth === right.keys?.auth
  );
}

export function isPushSubscriptionChangeMessage(data: unknown): boolean {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { type?: unknown }).type === 'PUSH_SUBSCRIPTION_CHANGED'
  );
}

export function pushSubscriptionBody(json: PushSubscriptionJSON): RegisterPushSubscriptionBody {
  const endpoint = json.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!endpoint || !p256dh || !auth) {
    throw new Error('Push subscription is missing its endpoint or encryption keys.');
  }
  return {
    subscription: {
      endpoint,
      expirationTime: json.expirationTime ?? null,
      keys: { p256dh, auth },
    },
    deviceLabel: thisDeviceLabel(),
  };
}

export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }
  return bytes;
}

function matchesApplicationServerKey(
  subscription: PushSubscription,
  applicationServerKey: Uint8Array<ArrayBuffer>,
): boolean {
  const existing = subscription.options.applicationServerKey;
  if (!existing) {
    return true;
  }
  const current = new Uint8Array(existing);
  if (current.length !== applicationServerKey.length) {
    return false;
  }
  for (let index = 0; index < current.length; index += 1) {
    if (current[index] !== applicationServerKey[index]) {
      return false;
    }
  }
  return true;
}

function thisDeviceLabel(): string {
  if (isIosLike()) {
    return 'iOS device';
  }
  if (isAndroidLike()) {
    return 'Android device';
  }
  return 'Desktop browser';
}

function availabilityMessage(): string {
  switch (detectBrowserPushAvailability()) {
    case 'insecure':
      return 'Push notifications require HTTPS.';
    case 'ios-install':
      return 'On iOS, add Harnesys to the Home Screen to enable push notifications.';
    case 'development':
      return 'Push notifications are available in the production build.';
    case 'unsupported':
      return 'This browser does not support push notifications.';
    case 'available':
      return '';
  }
}
