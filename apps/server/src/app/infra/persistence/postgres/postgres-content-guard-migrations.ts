import type { PostgresMigration } from './postgres-migration-runner.ts';

const CONTENT_GUARD_FINDINGS_MIGRATION: PostgresMigration = {
  version: '0079_content_guard_findings',
  statements: [
    `CREATE TABLE IF NOT EXISTS guard_findings (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  ts text NOT NULL,
  seam text NOT NULL,
  action text NOT NULL,
  planned_action text,
  dry_run integer NOT NULL DEFAULT 0,
  released_at text,
  agent_id text,
  thread_id text,
  run_id text,
  tool text,
  origin text,
  label text,
  score double precision,
  skipped text,
  signals_json text NOT NULL DEFAULT '[]',
  hits_json text NOT NULL DEFAULT '[]',
  line integer,
  excerpt text,
  content_hash text NOT NULL,
  usage_id text,
  model text,
  model_id text,
  rubric_hash text
)`,
    'CREATE INDEX IF NOT EXISTS guard_findings_org_ts_idx ON guard_findings(org_id, ts)',
    'CREATE INDEX IF NOT EXISTS guard_findings_org_action_ts_idx ON guard_findings(org_id, action, ts)',
    'CREATE INDEX IF NOT EXISTS guard_findings_org_seam_ts_idx ON guard_findings(org_id, seam, ts)',
    `CREATE TABLE IF NOT EXISTS guard_verdicts (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  content_hash text NOT NULL,
  profile_hash text NOT NULL,
  label text NOT NULL,
  score double precision NOT NULL,
  model text,
  created_at text NOT NULL,
  expires_at text NOT NULL,
  PRIMARY KEY (org_id, content_hash, profile_hash)
)`,
    'CREATE INDEX IF NOT EXISTS guard_verdicts_org_expires_idx ON guard_verdicts(org_id, expires_at)',
    `CREATE TABLE IF NOT EXISTS guard_releases (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  content_hash text NOT NULL,
  finding_id text,
  released_at text NOT NULL,
  released_by text,
  seam text,
  label text,
  score double precision,
  tool text,
  PRIMARY KEY (org_id, content_hash)
)`,
  ],
};

export const ORG_CONTENT_GUARD_MIGRATIONS: readonly PostgresMigration[] = [
  CONTENT_GUARD_FINDINGS_MIGRATION,
];
