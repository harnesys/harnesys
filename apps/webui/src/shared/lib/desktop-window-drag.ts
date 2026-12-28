import { getCurrentWindow } from '@tauri-apps/api/window';

const INTERACTIVE_SELECTOR = [
  'button',
  'a',
  'input',
  'textarea',
  'select',
  'label',
  'summary',
  '[contenteditable="true"]',
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="menu"]',
  '[role="dialog"]',
  '[data-window-drag-ignore]',
].join(',');

/**
 * Makes free space inside `[data-window-drag-region]` drag the desktop window
 * (and double-click maximize it), while leaving controls clickable.
 */
export function installDesktopWindowDragRegion(): () => void {
  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0 || event.defaultPrevented) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (!target?.closest('[data-window-drag-region]')) {
      return;
    }
    if (target.closest(INTERACTIVE_SELECTOR)) {
      return;
    }
    event.preventDefault();
    const appWindow = getCurrentWindow();
    if (event.detail >= 2) {
      void appWindow.toggleMaximize();
    } else {
      void appWindow.startDragging();
    }
  };
  document.addEventListener('mousedown', onMouseDown);
  return () => document.removeEventListener('mousedown', onMouseDown);
}
