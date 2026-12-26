import { create } from 'zustand';

interface MobileTabSheetState {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const useMobileTabSheetStore = create<MobileTabSheetState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
