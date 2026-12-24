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
  collapsedKinds: string[];
  onlyActive: boolean;
  toggleKind: (key: string) => void;
  toggleCollapsedKind: (key: string) => void;
  toggleOnlyActive: () => void;
  reset: () => void;
}

const FILTER_DEFAULTS = {
  hiddenKinds: [] as string[],
  onlyActive: false,
} as const;

const DEFAULTS = {
  ...FILTER_DEFAULTS,
  collapsedKinds: [] as string[],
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
      toggleCollapsedKind: (key) =>
        set((state) => ({
          collapsedKinds: state.collapsedKinds.includes(key)
            ? state.collapsedKinds.filter((item) => item !== key)
            : [...state.collapsedKinds, key],
        })),
      toggleOnlyActive: () => set((state) => ({ onlyActive: !state.onlyActive })),
      reset: () => set({ ...FILTER_DEFAULTS }),
    }),
    {
      name: AUTOMATIONS_FILTER_STORAGE_KEY,
      version: 2,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<AutomationsFilterState> & {
          showArchived?: boolean;
        };
        return {
          hiddenKinds: state.hiddenKinds ?? [],
          collapsedKinds: state.collapsedKinds ?? [],
          onlyActive: state.onlyActive ?? false,
        } as AutomationsFilterState;
      },
      partialize: (state) => ({
        hiddenKinds: state.hiddenKinds,
        collapsedKinds: state.collapsedKinds,
        onlyActive: state.onlyActive,
      }),
    },
  ),
);
