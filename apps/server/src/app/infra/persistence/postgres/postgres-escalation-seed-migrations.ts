import type { PostgresMigration } from './postgres-migration-runner.ts';

const ESCALATION_SEED_STATE_MIGRATION: PostgresMigration = {
  version: '0049_escalation_seed_state',
  statements: [
    `CREATE TABLE IF NOT EXISTS escalation_seed_state (
  org_id text PRIMARY KEY,
  seeded_at text NOT NULL
)`,
  ],
};

export const ORG_ESCALATION_SEED_MIGRATIONS: readonly PostgresMigration[] = [
  ESCALATION_SEED_STATE_MIGRATION,
];
