import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_MODE_PRESET_TOOLS_MIGRATION: PostgresMigration = {
  version: '0064_mode_preset_tools',
  statements: [
    `ALTER TABLE mode_presets
  ADD COLUMN IF NOT EXISTS tools_json text NOT NULL DEFAULT 'null'`,
  ],
};
