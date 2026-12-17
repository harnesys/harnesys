import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_EVAL_PARTICIPANT_RUNNER_OPTIONS_MIGRATION: PostgresMigration = {
  version: '0086_eval_participant_runner_options',
  statements: [
    `ALTER TABLE eval_participants ADD COLUMN IF NOT EXISTS model TEXT`,
    `ALTER TABLE eval_participants ADD COLUMN IF NOT EXISTS effort TEXT`,
    `ALTER TABLE eval_participants ADD COLUMN IF NOT EXISTS variant TEXT`,
  ],
};
