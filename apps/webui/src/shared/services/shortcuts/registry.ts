import { create } from 'zustand';
import type { ShortcutId } from '@/shared/config/shortcuts';

export type ShortcutHandler = (event: KeyboardEvent) => unknown;

export interface ShortcutRegistration {
  id: ShortcutId;
  handler: ShortcutHandler;
  allowInEditable: boolean;
  allowInModal: boolean;
  allowRepeat: boolean;
  preventDefault: boolean;
}

interface ShortcutsState {
  registrations: ShortcutRegistration[];
  dialogOpen: boolean;
  addRegistration: (registration: ShortcutRegistration) => void;
  removeRegistration: (registration: ShortcutRegistration) => void;
  openDialog: () => void;
  closeDialog: () => void;
}

export const useShortcutsStore = create<ShortcutsState>((set) => ({
  registrations: [],
  dialogOpen: false,
  addRegistration: (registration) =>
    set((state) => ({ registrations: [...state.registrations, registration] })),
  removeRegistration: (registration) =>
    set((state) => ({
      registrations: state.registrations.filter((entry) => entry !== registration),
    })),
  openDialog: () => set({ dialogOpen: true }),
  closeDialog: () => set({ dialogOpen: false }),
}));
