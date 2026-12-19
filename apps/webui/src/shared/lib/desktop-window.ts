interface TauriInternalsLike {
  metadata?: {
    currentWindow?: {
      label?: unknown;
    };
  };
}

interface WindowWithTauri extends Window {
  __TAURI_INTERNALS__?: TauriInternalsLike;
}

function tauriInternals(): TauriInternalsLike | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return (window as WindowWithTauri).__TAURI_INTERNALS__ ?? null;
}

export function desktopWindowLabel(): string | null {
  const label = tauriInternals()?.metadata?.currentWindow?.label;
  return typeof label === 'string' ? label : null;
}

export function isDesktopShell(): boolean {
  return tauriInternals() !== null;
}

export function isAssistantDesktopWindow(): boolean {
  const label = desktopWindowLabel();
  return label?.startsWith('assistant-') ?? false;
}

export function isMainDesktopWindow(): boolean {
  return desktopWindowLabel() === 'main';
}
