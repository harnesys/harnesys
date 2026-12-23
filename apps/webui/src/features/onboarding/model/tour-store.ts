import { create } from 'zustand';

interface ProductTourStore {
  active: boolean;
  orgId: string | null;
  session: number;
  stepIndex: number;
  start: (orgId: string) => void;
  close: () => void;
  setStep: (index: number) => void;
}

export const useProductTourStore = create<ProductTourStore>((set) => ({
  active: false,
  orgId: null,
  session: 0,
  stepIndex: 0,
  start: (orgId) =>
    set((state) => ({
      active: true,
      orgId,
      session: state.session + 1,
      stepIndex: 0,
    })),
  close: () => set({ active: false }),
  setStep: (stepIndex) => set({ stepIndex }),
}));
