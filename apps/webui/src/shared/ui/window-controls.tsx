import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useState } from 'react';
import { isWindowsDesktopShell } from '@/features/pwa/model/pwa';

function MinimizeIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M0 5.5h10" stroke="currentColor" strokeWidth="1" fill="none" />
    </svg>
  );
}

function MaximizeIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <rect x="0.5" y="0.5" width="9" height="9" stroke="currentColor" fill="none" />
    </svg>
  );
}

function RestoreIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M2.5 2.5v-2h7v7h-2" stroke="currentColor" fill="none" />
      <rect x="0.5" y="2.5" width="7" height="7" stroke="currentColor" fill="none" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" stroke="currentColor" strokeWidth="1.1" fill="none" />
    </svg>
  );
}

/**
 * Windows custom titlebar controls. The window is frameless on Windows, so
 * these replace the native minimize / maximize / close buttons on the right.
 */
export function WindowControls() {
  const windows = isWindowsDesktopShell();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!windows) {
      return undefined;
    }
    const appWindow = getCurrentWindow();
    let alive = true;
    const sync = () => {
      void appWindow
        .isMaximized()
        .then((value) => {
          if (alive) {
            setMaximized(value);
          }
        })
        .catch(() => undefined);
    };
    sync();
    let unlisten: (() => void) | undefined;
    void appWindow
      .onResized(sync)
      .then((stop) => {
        if (alive) {
          unlisten = stop;
        } else {
          stop();
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [windows]);

  if (!windows) {
    return null;
  }
  const appWindow = getCurrentWindow();
  return (
    <div
      className="window-controls"
      data-window-drag-ignore=""
      data-testid="window-controls"
      role="group"
      aria-label="Window controls"
    >
      <button
        type="button"
        className="window-control-button"
        title="Minimize"
        aria-label="Minimize"
        data-testid="window-control-minimize"
        onClick={() => void appWindow.minimize()}
      >
        <MinimizeIcon />
      </button>
      <button
        type="button"
        className="window-control-button"
        title={maximized ? 'Restore' : 'Maximize'}
        aria-label={maximized ? 'Restore' : 'Maximize'}
        data-testid="window-control-maximize"
        onClick={() => void appWindow.toggleMaximize()}
      >
        {maximized ? <RestoreIcon /> : <MaximizeIcon />}
      </button>
      <button
        type="button"
        className="window-control-button"
        title="Close"
        aria-label="Close"
        data-close=""
        data-testid="window-control-close"
        onClick={() => void appWindow.close()}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
