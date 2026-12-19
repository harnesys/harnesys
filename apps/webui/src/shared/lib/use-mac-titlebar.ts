import { useLayoutEffect } from 'react';
import { isMacDesktopShell } from '@/features/pwa/model/pwa';

export type MacTitlebarMode = 'modern' | 'integrated' | null;

/**
 * Tells the macOS titlebar CSS whether the current screen hosts the traffic
 * lights in its own header (Chrome-style) or needs the fallback drag strip.
 */
export function useMacTitlebarMode(mode: MacTitlebarMode): void {
  useLayoutEffect(() => {
    if (!isMacDesktopShell() || mode === null) {
      return undefined;
    }
    const root = document.documentElement;
    const previous = root.dataset.macTitlebar;
    root.dataset.macTitlebar = mode;
    return () => {
      if (previous === undefined) {
        delete root.dataset.macTitlebar;
      } else {
        root.dataset.macTitlebar = previous;
      }
    };
  }, [mode]);
}
