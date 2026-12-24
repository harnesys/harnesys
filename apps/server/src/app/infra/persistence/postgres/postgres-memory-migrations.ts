import type { PostgresMigration } from './postgres-migration-runner.ts';

const ORG_MEMORY_CORE_MIGRATION: PostgresMigration = {
  version: '0038_memory_core',
  statements: [
    `CREATE TABLE IF NOT EXISTS memory_pins (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  agent_name text NOT NULL,
  key text NOT NULL,
  text text NOT NULL,
  source text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, agent_name, key)
)`,
    `CREATE TABLE IF NOT EXISTS memory_facts (
  id text NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  agent_name text NOT NULL,
  scope text NOT NULL,
  text text NOT NULL,
  key text,
  thread_id text,
  source text NOT NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  importance integer NOT NULL DEFAULT 5,
  last_accessed_at text,
  access_count integer NOT NULL DEFAULT 0,
  superseded_by text,
  embedding bytea,
  embedding_model text,
  embed_error text,
  PRIMARY KEY (org_id, id),
  FOREIGN KEY (org_id, thread_id) REFERENCES threads(org_id, id) ON DELETE CASCADE
)`,
    `CREATE INDEX IF NOT EXISTS memory_facts_lookup_idx
  ON memory_facts(org_id, agent_name, scope, key)`,
    `CREATE INDEX IF NOT EXISTS memory_facts_thread_idx
  ON memory_facts(org_id, thread_id)`,
  ],
};

const ORG_MEMORY_REFLECTION_MIGRATION: PostgresMigration = {
  version: '0039_memory_reflection',
  statements: [
    `CREATE TABLE IF NOT EXISTS memory_consolidations (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  agent_name text NOT NULL,
  thread_id text NOT NULL,
  last_run_id text NOT NULL DEFAULT '',
  last_seq integer NOT NULL DEFAULT 0,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, agent_name, thread_id)
)`,
    `CREATE TABLE IF NOT EXISTS memory_reflects (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  agent_name text NOT NULL,
  last_reflected_at text NOT NULL,
  PRIMARY KEY (org_id, agent_name)
)`,
  ],
};

const ORG_MEMORY_PROMOTIONS_MIGRATION: PostgresMigration = {
  version: '0040_memory_promotions',
  statements: [
    `CREATE TABLE IF NOT EXISTS memory_promotions (
  id text NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  agent_name text NOT NULL,
  fact_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  instruction_block text,
  created_at text NOT NULL,
  decided_at text,
  decided_by text,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS memory_promotions_org_agent_fact_idx
  ON memory_promotions(org_id, agent_name, fact_id)`,
    `CREATE TABLE IF NOT EXISTS memory_traces (
  id text NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  agent_name text NOT NULL,
  fact_id text NOT NULL,
  text text NOT NULL,
  importance integer NOT NULL,
  verdict text NOT NULL CHECK (verdict IN ('promoted', 'dropped', 'fallback')),
  probability double precision,
  threshold double precision NOT NULL,
  model text,
  reason text,
  instructions text,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS memory_traces_org_agent_fact_idx
  ON memory_traces(org_id, agent_name, fact_id)`,
    `CREATE INDEX IF NOT EXISTS memory_traces_org_agent_created_idx
  ON memory_traces(org_id, agent_name, created_at)`,
  ],
};

const ORG_MEMORY_SETTINGS_MIGRATION: PostgresMigration = {
  version: '0041_memory_settings',
  statements: [
    `CREATE TABLE IF NOT EXISTS org_memory_settings (
  org_id text PRIMARY KEY REFERENCES orgs(id) ON DELETE CASCADE,
  embed_model_id text,
  decision_model_id text,
  triage_rubric text,
  last_crawl_at text,
  last_crawl_summary text,
  updated_at text NOT NULL
)`,
  ],
};

const ORG_MEMORY_ARCHIVE_MIGRATION: PostgresMigration = {
  version: '0065_memory_archive',
  statements: [`ALTER TABLE memory_facts ADD COLUMN IF NOT EXISTS archived_at text`],
};

const ORG_MEMORY_RETRIEVALS_MIGRATION: PostgresMigration = {
  version: '0066_memory_retrievals',
  statements: [
    `CREATE TABLE IF NOT EXISTS memory_retrievals (
  id text NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  agent_name text NOT NULL,
  thread_id text,
  run_id text,
  kind text NOT NULL CHECK (kind IN ('project', 'search', 'get')),
  query_hash text NOT NULL,
  fact_id text NOT NULL,
  score double precision,
  similarity double precision,
  rank integer NOT NULL,
  shown integer NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS memory_retrievals_org_agent_created_idx
  ON memory_retrievals(org_id, agent_name, created_at)`,
  ],
};

const ORG_MEMORY_PROMOTED_MIGRATION: PostgresMigration = {
  version: '0095_memory_facts_promoted',
  statements: [`ALTER TABLE memory_facts ADD COLUMN IF NOT EXISTS promoted_at text`],
};

const ORG_MEMORY_PROMOTED_BACKFILL_MIGRATION: PostgresMigration = {
  version: '0096_memory_promoted_backfill',
  statements: [
    `UPDATE memory_facts
        SET promoted_at = p.decided_at
       FROM memory_promotions p
      WHERE memory_facts.promoted_at IS NULL
        AND p.org_id = memory_facts.org_id
        AND p.agent_name = memory_facts.agent_name
        AND p.fact_id = memory_facts.id
        AND p.status = 'approved'`,
  ],
};

const ORG_MEMORY_TRIAGE_RUBRIC_RESET_MIGRATION: PostgresMigration = {
  version: '0097_memory_triage_rubric_reset',
  statements: [`UPDATE org_memory_settings SET triage_rubric = NULL`],
};

export const ORG_MEMORY_MIGRATIONS: readonly PostgresMigration[] = [
  ORG_MEMORY_CORE_MIGRATION,
  ORG_MEMORY_REFLECTION_MIGRATION,
  ORG_MEMORY_PROMOTIONS_MIGRATION,
  ORG_MEMORY_SETTINGS_MIGRATION,
  ORG_MEMORY_ARCHIVE_MIGRATION,
  ORG_MEMORY_RETRIEVALS_MIGRATION,
  ORG_MEMORY_PROMOTED_MIGRATION,
  ORG_MEMORY_PROMOTED_BACKFILL_MIGRATION,
  ORG_MEMORY_TRIAGE_RUBRIC_RESET_MIGRATION,
];
