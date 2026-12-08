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
  updated_at TEXT NOT NULL
);
`;
