import { env } from '@/shared/config/env';

const DESKTOP_ENABLED_KEY_PREFIX = 'harnesys.notifications.desktop-enabled:';
const OVERLAY_BADGE_SIZE = 32;
const overlayBadgeCache = new Map<string, Uint8Array>();

let desktopActionListener: Promise<void> | null = null;

function desktopEnabledKey(orgId: string): string {
  return `${DESKTOP_ENABLED_KEY_PREFIX}${orgId}`;
}

function isWindowsDesktop(): boolean {
  return typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);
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

async function focusAndNavigate(targetUrl: string): Promise<void> {
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const appWindow = getCurrentWindow();
    await appWindow.unminimize();
    await appWindow.show();
    await appWindow.setFocus();
  } catch {
    // Still navigate the webview if window activation is unavailable.
  }
  try {
    window.location.assign(targetUrl);
  } catch {
    return;
  }
}

function ensureDesktopActionListener(): Promise<void> {
  if (!desktopActionListener) {
    desktopActionListener = (async () => {
      const { onAction } = await import('@tauri-apps/plugin-notification');
      await onAction((event) => {
        if (event.actionId !== 'tap') {
          return;
        }
        const extraUrl = event.notification?.extra?.url;
        const targetUrl = typeof extraUrl === 'string' && extraUrl.length > 0 ? extraUrl : '/';
        void focusAndNavigate(targetUrl);
      });
    })().catch((error: unknown) => {
      desktopActionListener = null;
      throw error;
    });
  }
  return desktopActionListener;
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
    await ensureDesktopActionListener();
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

function overlayBadgeLabel(count: number): string {
  return count > 9 ? '9+' : String(count);
}

function renderOverlayBadgePng(label: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('Canvas is unavailable.'));
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = OVERLAY_BADGE_SIZE;
    canvas.height = OVERLAY_BADGE_SIZE;
    const context = canvas.getContext('2d');
    if (!context) {
      reject(new Error('Canvas 2D is unavailable.'));
      return;
    }
    const center = OVERLAY_BADGE_SIZE / 2;
    context.clearRect(0, 0, OVERLAY_BADGE_SIZE, OVERLAY_BADGE_SIZE);
    context.fillStyle = '#dc2626';
    context.beginPath();
    context.arc(center, center, center - 1, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#ffffff';
    context.font = label.length > 1 ? 'bold 14px sans-serif' : 'bold 20px sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(label, center, center + 1);
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Overlay badge rendering failed.'));
        return;
      }
      void blob.arrayBuffer().then(
        (buffer) => resolve(new Uint8Array(buffer)),
        (error: unknown) => reject(error),
      );
    }, 'image/png');
  });
}

async function overlayBadgeBytes(count: number): Promise<Uint8Array> {
  const label = overlayBadgeLabel(count);
  const cached = overlayBadgeCache.get(label);
  if (cached) {
    return cached;
  }
  const bytes = await renderOverlayBadgePng(label);
  overlayBadgeCache.set(label, bytes);
  return bytes;
}

export async function setDesktopBadge(count: number): Promise<void> {
  if (!isDesktopNotificationsSupported()) {
    return;
  }
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const appWindow = getCurrentWindow();
    if (isWindowsDesktop()) {
      const bytes = count > 0 ? await overlayBadgeBytes(count) : undefined;
      await appWindow.setOverlayIcon(bytes);
      return;
    }
    await appWindow.setBadgeCount(count > 0 ? count : undefined);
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

export function isDesktopAutostartSupported(): boolean {
  return isDesktopNotificationsSupported();
}

export async function isDesktopAutostartEnabled(): Promise<boolean> {
  if (!isDesktopAutostartSupported()) {
    return false;
  }
  try {
    const { isEnabled } = await import('@tauri-apps/plugin-autostart');
    return await isEnabled();
  } catch {
    return false;
  }
}

export async function setDesktopAutostartEnabled(enabled: boolean): Promise<void> {
  if (!isDesktopAutostartSupported()) {
    return;
  }
  const { enable, disable } = await import('@tauri-apps/plugin-autostart');
  if (enabled) {
    await enable();
  } else {
    await disable();
  }
}
