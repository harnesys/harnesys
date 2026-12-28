export type InstallOutcome = 'accepted' | 'dismissed';

export interface InstallChoice {
  outcome: InstallOutcome;
  platform: string;
}

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<InstallChoice>;
  prompt: () => Promise<void>;
}

interface StandaloneNavigator extends Navigator {
  standalone?: boolean;
}

const INSTALL_DISMISSED_KEY = 'harnesys.pwa.install-dismissed';

export function isTauriShell(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function isMacDesktopShell(): boolean {
  if (!isTauriShell() || typeof navigator === 'undefined') {
    return false;
  }
  return /Mac/.test(navigator.platform) || /Macintosh|Mac OS X/i.test(navigator.userAgent);
}

export function isWindowsDesktopShell(): boolean {
  if (!isTauriShell() || typeof navigator === 'undefined') {
    return false;
  }
  return /Win/.test(navigator.platform) || /Windows/i.test(navigator.userAgent);
}

export function isSecurePwaContext(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext && 'serviceWorker' in navigator;
}

export function shouldRegisterServiceWorker(): boolean {
  return import.meta.env.PROD && isSecurePwaContext() && !isTauriShell();
}

export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  for (const mode of ['standalone', 'fullscreen', 'minimal-ui']) {
    if (window.matchMedia(`(display-mode: ${mode})`).matches) {
      return true;
    }
  }
  const nav = navigator as StandaloneNavigator;
  return nav.standalone === true;
}

export function isIosLike(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  if (/iPad|iPhone|iPod/.test(navigator.userAgent)) {
    return true;
  }
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

export function isAndroidLike(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

export function readInstallDismissed(): boolean {
  try {
    return localStorage.getItem(INSTALL_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeInstallDismissed(): void {
  try {
    localStorage.setItem(INSTALL_DISMISSED_KEY, '1');
  } catch {
    return;
  }
}

export function applyServiceWorkerUpdate(registration: ServiceWorkerRegistration | null): void {
  const waiting = registration?.waiting;
  if (!waiting) {
    window.location.reload();
    return;
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), {
    once: true,
  });
  waiting.postMessage({ type: 'SKIP_WAITING' });
}
