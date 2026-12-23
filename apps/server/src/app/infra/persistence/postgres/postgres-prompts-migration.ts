import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_PROMPTS_MIGRATION: PostgresMigration = {
  version: '0094_prompts',
  statements: [
    `CREATE TABLE IF NOT EXISTS prompts (
  org_id text NOT NULL,
  id text NOT NULL,
  name text NOT NULL,
  description text NOT NULL,
  scope text NOT NULL DEFAULT 'org',
  agent_ids_json text NOT NULL DEFAULT '[]',
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, name)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS prompts_org_id_name_unique
  ON prompts(org_id, name)`,
  ],
};
