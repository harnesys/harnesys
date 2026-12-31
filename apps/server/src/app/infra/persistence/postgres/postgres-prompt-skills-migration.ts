import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_PROMPT_SKILLS_MIGRATION: PostgresMigration = {
  version: '0105_prompt_skills',
  statements: [
    `ALTER TABLE prompts
      ADD COLUMN IF NOT EXISTS skills_json text NOT NULL DEFAULT '[]'`,
  ],
};
