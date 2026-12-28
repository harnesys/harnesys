import { create } from 'zustand';

interface LspServersVersionState {
  version: number;
  bump: () => void;
}

const useLspServersVersionStore = create<LspServersVersionState>((set) => ({
  version: 0,
  bump: () => set((state) => ({ version: state.version + 1 })),
}));

export function notifyLspServersChanged(): void {
  useLspServersVersionStore.getState().bump();
}

export function useLspServersVersion(): number {
  return useLspServersVersionStore((state) => state.version);
}
