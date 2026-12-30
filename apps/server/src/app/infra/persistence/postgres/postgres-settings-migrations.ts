import type { PostgresMigration } from './postgres-migration-runner.ts';

const ORG_SETTINGS_MIGRATION: PostgresMigration = {
  version: '0061_org_settings',
  statements: [
    `CREATE TABLE IF NOT EXISTS org_settings (
  org_id text PRIMARY KEY REFERENCES orgs(id) ON DELETE CASCADE,
  general text NOT NULL DEFAULT '{}',
  browser text NOT NULL DEFAULT '{}',
  web_search text NOT NULL DEFAULT '{}',
  toolchain text NOT NULL DEFAULT '{}',
  delivery text NOT NULL DEFAULT '{}',
  vcs text NOT NULL DEFAULT '{}',
  onboarding text NOT NULL DEFAULT '{}',
  updated_at text NOT NULL
)`,
  ],
};

const ORG_SETTINGS_CONTENT_GUARD_MIGRATION: PostgresMigration = {
  version: '0077_org_settings_content_guard',
  statements: [
    "ALTER TABLE org_settings ADD COLUMN IF NOT EXISTS content_guard text NOT NULL DEFAULT '{}'",
  ],
};

const ORG_SETTINGS_AUTO_MODE_MIGRATION: PostgresMigration = {
  version: '0100_org_settings_auto_mode',
  statements: [
    "ALTER TABLE org_settings ADD COLUMN IF NOT EXISTS auto_mode text NOT NULL DEFAULT '{}'",
  ],
};

const ORG_SETTINGS_PROMPT_ENHANCER_MIGRATION: PostgresMigration = {
  version: '0107_org_settings_prompt_enhancer',
  statements: [
    "ALTER TABLE org_settings ADD COLUMN IF NOT EXISTS prompt_enhancer text NOT NULL DEFAULT '{}'",
  ],
};

export const ORG_SETTINGS_MIGRATIONS: readonly PostgresMigration[] = [
  ORG_SETTINGS_MIGRATION,
  ORG_SETTINGS_CONTENT_GUARD_MIGRATION,
  ORG_SETTINGS_AUTO_MODE_MIGRATION,
  ORG_SETTINGS_PROMPT_ENHANCER_MIGRATION,
];
