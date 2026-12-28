import { useLayoutEffect } from 'react';
import { isMacDesktopShell, isWindowsDesktopShell } from '@/features/pwa/model/pwa';

export type DesktopTitlebarMode = 'modern' | 'integrated' | null;

/**
 * Tells the desktop titlebar CSS whether the current screen hosts the window
 * controls in its own header (Chrome-style) or needs the fallback drag strip.
 */
export function useDesktopTitlebarMode(mode: DesktopTitlebarMode): void {
  useLayoutEffect(() => {
    const mac = isMacDesktopShell();
    const windows = isWindowsDesktopShell();
    if ((!mac && !windows) || mode === null) {
      return undefined;
    }
    const root = document.documentElement;
    const key = mac ? 'macTitlebar' : 'windowsTitlebar';
    const previous = root.dataset[key];
    root.dataset[key] = mode;
    return () => {
      if (previous === undefined) {
        delete root.dataset[key];
      } else {
        root.dataset[key] = previous;
      }
    };
  }, [mode]);
}
