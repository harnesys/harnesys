export interface ScriptEnvRow {
  key: string;
  value: string;
}

export const SCRIPT_ENV_KEY_PATTERN = /^[A-Z_][A-Z0-9_]*$/;

export function scriptEnvToRows(value: Record<string, string> | undefined): ScriptEnvRow[] {
  return Object.entries(value ?? {}).map(([key, entryValue]) => ({
    key,
    value: entryValue,
  }));
}

export function scriptEnvRowsToRecord(rows: readonly ScriptEnvRow[]): Record<string, string> {
  const record: Record<string, string> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (key.length === 0) {
      continue;
    }
    record[key] = row.value;
  }
  return record;
}

export function isValidScriptEnvKey(key: string): boolean {
  return SCRIPT_ENV_KEY_PATTERN.test(key.trim());
}

export function vaultPlaceholder(kind: 'secret' | 'variable', name: string): string {
  const prefix = kind === 'secret' ? 'secret' : 'var';
  return `\${${prefix}:${name}}`;
}
