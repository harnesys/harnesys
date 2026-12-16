import { env } from '@/shared/config/env';

const DESKTOP_ENABLED_KEY_PREFIX = 'harnesys.notifications.desktop-enabled:';

function desktopEnabledKey(orgId: string): string {
  return `${DESKTOP_ENABLED_KEY_PREFIX}${orgId}`;
}

export function isDesktopNotificationsSupported(): boolean {
  return env.isTauri;
}

export async function isDesktopNotificationPermissionGranted(): Promise<boolean> {
  if (!isDesktopNotificationsSupported()) {
    return false;
  }
  try {
    const { isPermissionGranted } = await import('@tauri-apps/plugin-notification');
    return await isPermissionGranted();
  } catch {
    return false;
  }
}

export async function requestDesktopNotificationPermission(): Promise<boolean> {
  if (!isDesktopNotificationsSupported()) {
    return false;
  }
  try {
    const { isPermissionGranted, requestPermission } = await import(
      '@tauri-apps/plugin-notification'
    );
    if (await isPermissionGranted()) {
      return true;
    }
    return (await requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

export async function showDesktopNotification(input: {
  title: string;
  body: string;
  url?: string;
}): Promise<boolean> {
  if (!isDesktopNotificationsSupported()) {
    return false;
  }
  try {
    const { isPermissionGranted, sendNotification } = await import(
      '@tauri-apps/plugin-notification'
    );
    if (!(await isPermissionGranted())) {
      return false;
    }
    sendNotification({
      title: input.title,
      body: input.body,
      extra: input.url === undefined ? undefined : { url: input.url },
    });
    return true;
  } catch {
    return false;
  }
}

export async function setDesktopBadge(count: number): Promise<void> {
  if (!isDesktopNotificationsSupported()) {
    return;
  }
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    // Windows has no numeric app badge API in Tauri; the call rejects and is swallowed.
    await getCurrentWindow().setBadgeCount(count > 0 ? count : undefined);
  } catch {
    return;
  }
}

export function isDesktopNotificationsEnabled(orgId: string): boolean {
  if (!isDesktopNotificationsSupported()) {
    return false;
  }
  try {
    return localStorage.getItem(desktopEnabledKey(orgId)) === '1';
  } catch {
    return false;
  }
}

export function setDesktopNotificationsEnabled(orgId: string, enabled: boolean): void {
  if (!isDesktopNotificationsSupported()) {
    return;
  }
  try {
    if (enabled) {
      localStorage.setItem(desktopEnabledKey(orgId), '1');
    } else {
      localStorage.removeItem(desktopEnabledKey(orgId));
    }
  } catch {
    return;
  }
}
