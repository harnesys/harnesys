export const CREATE_ORG_SETTINGS_SQL = `
CREATE TABLE IF NOT EXISTS org_settings (
  org_id TEXT PRIMARY KEY NOT NULL,
  general TEXT NOT NULL DEFAULT '{}',
  browser TEXT NOT NULL DEFAULT '{}',
  web_search TEXT NOT NULL DEFAULT '{}',
  toolchain TEXT NOT NULL DEFAULT '{}',
  delivery TEXT NOT NULL DEFAULT '{}',
  vcs TEXT NOT NULL DEFAULT '{}',
  onboarding TEXT NOT NULL DEFAULT '{}',
  content_guard TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);
`;

export function migrateOrgSettingsContentGuardColumn(
  exec: (sql: string) => void,
  all: (sql: string) => { name: string }[],
): void {
  const present = new Set(all('PRAGMA table_info(org_settings)').map((column) => column.name));
  if (present.size === 0 || present.has('content_guard')) {
    return;
  }
  exec("ALTER TABLE org_settings ADD COLUMN content_guard TEXT NOT NULL DEFAULT '{}'");
}
