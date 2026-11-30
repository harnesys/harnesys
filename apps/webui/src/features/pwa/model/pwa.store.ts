import { create } from 'zustand';
import {
  applyServiceWorkerUpdate,
  type BeforeInstallPromptEvent,
  type InstallChoice,
  isStandaloneDisplay,
  writeInstallDismissed,
} from './pwa';

export type PwaUpdateStatus = 'idle' | 'checking' | 'current' | 'available';
export type InstallOutcome = InstallChoice['outcome'] | 'unavailable';

interface PwaState {
  installEvent: BeforeInstallPromptEvent | null;
  installed: boolean;
  updateStatus: PwaUpdateStatus;
  registration: ServiceWorkerRegistration | null;
  setInstallEvent: (event: BeforeInstallPromptEvent) => void;
  setRegistration: (registration: ServiceWorkerRegistration) => void;
  setUpdateStatus: (status: PwaUpdateStatus) => void;
  markInstalled: () => void;
  install: () => Promise<InstallOutcome>;
  dismissInstall: () => void;
  checkForUpdate: () => Promise<void>;
  applyUpdate: () => void;
}

export const usePwaStore = create<PwaState>((set, get) => ({
  installEvent: null,
  installed: isStandaloneDisplay(),
  updateStatus: 'idle',
  registration: null,
  setInstallEvent: (event) => set({ installEvent: event }),
  setRegistration: (registration) => set({ registration }),
  setUpdateStatus: (updateStatus) => set({ updateStatus }),
  markInstalled: () => set({ installed: true, installEvent: null }),
  install: async () => {
    const event = get().installEvent;
    if (!event) {
      return 'unavailable';
    }
    await event.prompt();
    const choice = await event.userChoice;
    set({ installEvent: null });
    if (choice.outcome === 'accepted') {
      set({ installed: true });
    }
    return choice.outcome;
  },
  dismissInstall: () => {
    writeInstallDismissed();
    set({ installEvent: null });
  },
  checkForUpdate: async () => {
    const registration = get().registration;
    if (!registration) {
      return;
    }
    set({ updateStatus: 'checking' });
    try {
      await registration.update();
      set({
        updateStatus: registration.waiting || registration.installing ? 'available' : 'current',
      });
    } catch {
      set({ updateStatus: 'current' });
    }
  },
  applyUpdate: () => {
    set({ updateStatus: 'idle' });
    applyServiceWorkerUpdate(get().registration);
  },
}));
