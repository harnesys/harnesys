import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_EVAL_SCORECARD_MIGRATION: PostgresMigration = {
  version: '0085_eval_scorecards',
  statements: [
    `ALTER TABLE eval_participants ADD COLUMN IF NOT EXISTS model text`,
    `ALTER TABLE eval_participants ADD COLUMN IF NOT EXISTS effort text`,
    `ALTER TABLE eval_participants ADD COLUMN IF NOT EXISTS variant text`,
    `CREATE TABLE IF NOT EXISTS eval_scorecards (
  org_id text NOT NULL,
  id text NOT NULL,
  bench_id text NOT NULL,
  suite_key text NOT NULL,
  suite_version integer NOT NULL,
  suite_hash text NOT NULL,
  variant_id text NOT NULL,
  variant_hash text NOT NULL,
  agent_id text,
  created_by_user_id text NOT NULL,
  payload_json text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS eval_scorecards_org_created_idx
  ON eval_scorecards(org_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS eval_scorecards_org_agent_idx
  ON eval_scorecards(org_id, agent_id)`,
    `CREATE INDEX IF NOT EXISTS eval_scorecards_org_variant_hash_idx
  ON eval_scorecards(org_id, variant_hash)`,
  ],
};
