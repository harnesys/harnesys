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

const PUSH_DB_NAME = 'harnesys-push';
const PUSH_DB_STORE = 'pending';
const PUSH_PENDING_KEY = 'pending';

interface PendingPushRecord {
  subscription: PushSubscriptionJSON;
  storedAt?: number;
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
  await registerPushSubscription(orgId, pushSubscriptionBody(subscription.toJSON()));
}

export async function disableBrowserPush(orgId: string): Promise<void> {
  const subscription = await getLocalPushSubscription();
  if (subscription) {
    const endpoint = subscription.endpoint;
    await unregisterPushSubscription(orgId, { endpoint });
    await subscription.unsubscribe();
    await clearPendingPushSubscription();
    return;
  }
  const pending = await readPendingPushSubscription();
  if (pending?.subscription.endpoint) {
    await unregisterPushSubscription(orgId, { endpoint: pending.subscription.endpoint });
  }
  await clearPendingPushSubscription();
}

export async function removePushDevice(orgId: string, endpoint: string): Promise<void> {
  await unregisterPushSubscription(orgId, { endpoint });
  const subscription = await getLocalPushSubscription();
  if (subscription && subscription.endpoint === endpoint) {
    await subscription.unsubscribe();
  }
  const pending = await readPendingPushSubscription();
  if (pending?.subscription.endpoint === endpoint) {
    await clearPendingPushSubscription();
  }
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
  const pending = await readPendingPushSubscription();
  const local = await getLocalPushSubscription();
  if (local && pending && pending.subscription.endpoint !== local.endpoint) {
    await clearPendingPushSubscription();
  }
  const json = local?.toJSON() ?? pending?.subscription ?? null;
  if (!json?.endpoint) {
    if (pending) {
      await clearPendingPushSubscription();
    }
    return;
  }
  const known = settings.push.devices.some((device) => device.endpoint === json.endpoint);
  if (!known) {
    await registerPushSubscription(orgId, pushSubscriptionBody(json));
  }
  if (pending && pending.subscription.endpoint === json.endpoint) {
    await clearPendingPushSubscription();
  }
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

function openPushDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PUSH_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PUSH_DB_STORE)) {
        db.createObjectStore(PUSH_DB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readPendingPushSubscription(): Promise<PendingPushRecord | null> {
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  try {
    const db = await openPushDb();
    try {
      const value = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(PUSH_DB_STORE, 'readonly');
        const request = tx.objectStore(PUSH_DB_STORE).get(PUSH_PENDING_KEY);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return parsePendingRecord(value);
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearPendingPushSubscription(): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return;
  }
  try {
    const db = await openPushDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PUSH_DB_STORE, 'readwrite');
        tx.objectStore(PUSH_DB_STORE).delete(PUSH_PENDING_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return;
  }
}

function parsePendingRecord(value: unknown): PendingPushRecord | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const subscription = (value as { subscription?: unknown }).subscription;
  if (typeof subscription !== 'object' || subscription === null) {
    return null;
  }
  const record = subscription as {
    endpoint?: unknown;
    expirationTime?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  };
  if (
    typeof record.endpoint !== 'string' ||
    typeof record.keys?.p256dh !== 'string' ||
    typeof record.keys?.auth !== 'string'
  ) {
    return null;
  }
  return {
    subscription: {
      endpoint: record.endpoint,
      expirationTime: typeof record.expirationTime === 'number' ? record.expirationTime : null,
      keys: { p256dh: record.keys.p256dh, auth: record.keys.auth },
    },
  };
}
