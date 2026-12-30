export const CREATE_ORG_SETTINGS_SQL = `
CREATE TABLE IF NOT EXISTS org_settings (
  org_id TEXT PRIMARY KEY NOT NULL,
  general TEXT NOT NULL DEFAULT '{}',
  browser TEXT NOT NULL DEFAULT '{}',
  web_search TEXT NOT NULL DEFAULT '{}',
  toolchain TEXT NOT NULL DEFAULT '{}',
  delivery TEXT NOT NULL DEFAULT '{}',
  vcs TEXT NOT NULL DEFAULT '{}',
  prompt_enhancer TEXT NOT NULL DEFAULT '{}',
  onboarding TEXT NOT NULL DEFAULT '{}',
  auto_mode TEXT NOT NULL DEFAULT '{}',
  content_guard TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);
`;

export function migrateOrgSettingsContentGuardColumn(
  exec: (sql: string) => void,
  all: (sql: string) => { name: string }[],
): void {
  ensureOrgSettingsColumn(exec, all, 'content_guard');
}

export function migrateOrgSettingsAutoModeColumn(
  exec: (sql: string) => void,
  all: (sql: string) => { name: string }[],
): void {
  ensureOrgSettingsColumn(exec, all, 'auto_mode');
}

export function migrateOrgSettingsPromptEnhancerColumn(
  exec: (sql: string) => void,
  all: (sql: string) => { name: string }[],
): void {
  ensureOrgSettingsColumn(exec, all, 'prompt_enhancer');
}

function ensureOrgSettingsColumn(
  exec: (sql: string) => void,
  all: (sql: string) => { name: string }[],
  column: string,
): void {
  const present = new Set(all('PRAGMA table_info(org_settings)').map((entry) => entry.name));
  if (present.size === 0 || present.has(column)) {
    return;
  }
  exec(`ALTER TABLE org_settings ADD COLUMN ${column} TEXT NOT NULL DEFAULT '{}'`);
}
