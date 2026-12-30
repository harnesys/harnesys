import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_EXECUTION_SANDBOX_POLICY_MIGRATION: PostgresMigration = {
  version: '0105_execution_sandbox_policy',
  statements: [
    `ALTER TABLE execution_profiles
      ADD COLUMN IF NOT EXISTS sandbox_policy text NOT NULL DEFAULT '{"mode":"off"}'`,
    `ALTER TABLE org_execution_settings
      ADD COLUMN IF NOT EXISTS default_host_sandbox_mode text NOT NULL DEFAULT 'off'`,
  ],
};
