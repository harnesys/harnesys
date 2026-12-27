export interface DesktopDiagnostics {
  logPath: string | null;
  tail: string;
}

export async function getDesktopDiagnostics(): Promise<DesktopDiagnostics | null> {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) {
    return null;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  try {
    return await invoke<DesktopDiagnostics>('desktop_diagnostics');
  } catch {
    return null;
  }
}
