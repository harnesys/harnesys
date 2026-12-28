import type { Database } from 'bun:sqlite';
import type { UserActorSeed } from '../identity-sqlite/identity-user-actor-seed.ts';
import { insertUserActorSeeds } from './org-actor-seed.ts';

export const CREATE_ACTORS_SQL = `
CREATE TABLE IF NOT EXISTS actors (
  id           TEXT PRIMARY KEY,
  org_id       TEXT NOT NULL,
  kind         TEXT NOT NULL,
  ref_id       TEXT NOT NULL,
  display_name TEXT NOT NULL,
  handle       TEXT,
  avatar       TEXT,
  color        TEXT,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','departed')),
  listed       INTEGER NOT NULL DEFAULT 1,
  last_seen_at TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  UNIQUE (org_id, kind, ref_id)
);
CREATE INDEX IF NOT EXISTS actors_org_kind_status_idx ON actors(org_id, kind, status);
CREATE INDEX IF NOT EXISTS actors_org_display_idx ON actors(org_id, display_name);
CREATE INDEX IF NOT EXISTS actors_org_created_id_idx ON actors(org_id, created_at, id);
`;

export function applyActorsMigration(
  sqlite: Database,
  orgId: string,
  seeds: readonly UserActorSeed[] = [],
): number {
  sqlite.exec(CREATE_ACTORS_SQL);
  return insertUserActorSeeds(sqlite, orgId, seeds);
}
