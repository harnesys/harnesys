import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ClientAutomation } from '@/entities/automation';
import { AUTOMATIONS_FILTER_STORAGE_KEY } from '@/shared/config/constants';

export function automationKindKey(
  automation: Pick<ClientAutomation, 'integrationId' | 'kind'>,
): string {
  return `${automation.integrationId}:${automation.kind}`;
}

interface AutomationsFilterState {
  hiddenKinds: string[];
  onlyActive: boolean;
  showArchived: boolean;
  query: string;
  toggleKind: (key: string) => void;
  toggleOnlyActive: () => void;
  toggleShowArchived: () => void;
  setQuery: (query: string) => void;
  reset: () => void;
}

const FILTER_DEFAULTS = {
  hiddenKinds: [] as string[],
  onlyActive: false,
  showArchived: false,
} as const;

const DEFAULTS = {
  ...FILTER_DEFAULTS,
  query: '',
} as const;

export const useAutomationsFilter = create<AutomationsFilterState>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      toggleKind: (key) =>
        set((state) => ({
          hiddenKinds: state.hiddenKinds.includes(key)
            ? state.hiddenKinds.filter((item) => item !== key)
            : [...state.hiddenKinds, key],
        })),
      toggleOnlyActive: () => set((state) => ({ onlyActive: !state.onlyActive })),
      toggleShowArchived: () => set((state) => ({ showArchived: !state.showArchived })),
      setQuery: (query) => set({ query }),
      reset: () => set({ ...FILTER_DEFAULTS }),
    }),
    {
      name: AUTOMATIONS_FILTER_STORAGE_KEY,
      partialize: (state) => ({
        hiddenKinds: state.hiddenKinds,
        onlyActive: state.onlyActive,
        showArchived: state.showArchived,
        query: state.query,
      }),
    },
  ),
);
