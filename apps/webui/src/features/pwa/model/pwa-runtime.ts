import { type BeforeInstallPromptEvent, isTauriShell, shouldRegisterServiceWorker } from './pwa';
import { usePwaStore } from './pwa.store';

export function startPwaRuntime(): void {
  if (typeof window === 'undefined' || isTauriShell()) {
    return;
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    usePwaStore.getState().setInstallEvent(event as BeforeInstallPromptEvent);
  });
  window.addEventListener('appinstalled', () => {
    usePwaStore.getState().markInstalled();
  });
  if (!shouldRegisterServiceWorker()) {
    return;
  }
  void registerServiceWorker();
}

async function registerServiceWorker(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
    usePwaStore.getState().setRegistration(registration);
    watchRegistration(registration);
  } catch {
    return;
  }
}

function watchRegistration(registration: ServiceWorkerRegistration): void {
  const reportWaiting = () => {
    if (navigator.serviceWorker.controller && registration.waiting) {
      usePwaStore.getState().setUpdateStatus('available');
    }
  };
  const watchInstalling = () => {
    const worker = registration.installing;
    if (!worker) {
      return;
    }
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') {
        reportWaiting();
      }
    });
  };
  registration.addEventListener('updatefound', watchInstalling);
  if (registration.installing) {
    watchInstalling();
  }
  reportWaiting();
}
