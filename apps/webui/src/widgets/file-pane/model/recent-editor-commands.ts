const RECENT_COMMANDS_STORAGE_KEY = 'studio-editor-command-palette-recent';
const MAX_RECENT_COMMANDS = 8;

export function loadRecentEditorCommands(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_COMMANDS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

export function rememberEditorCommand(commandId: string): void {
  const current = loadRecentEditorCommands();
  const next = [commandId, ...current.filter((id) => id !== commandId)].slice(
    0,
    MAX_RECENT_COMMANDS,
  );
  try {
    localStorage.setItem(RECENT_COMMANDS_STORAGE_KEY, JSON.stringify(next));
  } catch {}
}
