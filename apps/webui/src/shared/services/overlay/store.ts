import type { ComponentType } from 'react';
import { create } from 'zustand';
import type { OverlayComponentProps, OverlayKind, OverlayOptions, OverlayState } from './types';

const empty: OverlayState = {
  kind: null,
  component: null,
  options: null,
  resolver: null,
};
let nextInstanceId = 0;
type OverlayStore = OverlayState & {
  instanceId: number;
  open: (
    kind: OverlayKind,
    component: ComponentType<OverlayComponentProps<unknown, unknown>>,
    options: OverlayOptions,
    resolver: (value?: unknown) => void,
  ) => void;
  close: () => void;
  patchOptions: (partial: Partial<OverlayOptions>) => void;
};
export const useOverlayStore = create<OverlayStore>((set) => ({
  ...empty,
  instanceId: 0,
  open(kind, component, options, resolver) {
    nextInstanceId += 1;
    set({ kind, component, options, resolver, instanceId: nextInstanceId });
  },
  close() {
    set((state) => ({ ...empty, instanceId: state.instanceId }));
  },
  patchOptions(partial) {
    set((state) => {
      if (!state.options) {
        return state;
      }
      return { options: { ...state.options, ...partial } };
    });
  },
}));
export function patchOverlayOptions(partial: Partial<OverlayOptions>): void {
  useOverlayStore.getState().patchOptions(partial);
}
