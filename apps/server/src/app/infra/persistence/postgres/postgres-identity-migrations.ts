import type { Kysely } from 'kysely';
import type { IdentityDB } from '../schema/identity-db.ts';
import { type PostgresMigration, runPostgresMigrations } from './postgres-migration-runner.ts';

const IDENTITY_MIGRATION_LOCK_NAME = 'harnesys_identity_schema_migrations';

const IDENTITY_SCHEMA_MIGRATION: PostgresMigration = {
  version: '0001_identity',
  statements: [
    `CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  login text NOT NULL,
  name text NOT NULL,
  avatar text,
  color text,
  password_hash text NOT NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL
)`,
    'CREATE UNIQUE INDEX IF NOT EXISTS users_login_unique ON users(login)',
    `CREATE TABLE IF NOT EXISTS memberships (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id text NOT NULL,
  capabilities_json text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (user_id, org_id)
)`,
    'CREATE INDEX IF NOT EXISTS memberships_org_idx ON memberships(org_id)',
    `CREATE TABLE IF NOT EXISTS sessions (
  id text PRIMARY KEY,
  family_id text NOT NULL,
  user_id text NOT NULL,
  org_id text NOT NULL,
  refresh_hash text NOT NULL,
  access_hash text NOT NULL,
  created_at text NOT NULL,
  last_used_at text NOT NULL,
  expires_at text NOT NULL,
  absolute_expires_at text NOT NULL,
  revoked_at text,
  revoked_reason text
)`,
    'CREATE UNIQUE INDEX IF NOT EXISTS sessions_refresh_hash_unique ON sessions(refresh_hash)',
    'CREATE UNIQUE INDEX IF NOT EXISTS sessions_access_hash_unique ON sessions(access_hash)',
    'CREATE INDEX IF NOT EXISTS sessions_family_idx ON sessions(family_id)',
    'CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id)',
    `CREATE TABLE IF NOT EXISTS consumed_refreshes (
  refresh_hash text PRIMARY KEY,
  family_id text NOT NULL,
  consumed_at text NOT NULL
)`,
    `CREATE TABLE IF NOT EXISTS login_attempts (
  login text NOT NULL,
  at text NOT NULL
)`,
    'CREATE INDEX IF NOT EXISTS login_attempts_login_idx ON login_attempts(login, at)',
    `CREATE TABLE IF NOT EXISTS user_invites (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  code text,
  code_hash text NOT NULL,
  capabilities_json text NOT NULL,
  created_at text,
  expires_at text NOT NULL,
  used_at text,
  created_by text NOT NULL
)`,
    'CREATE UNIQUE INDEX IF NOT EXISTS user_invites_code_hash_unique ON user_invites(code_hash)',
    'CREATE INDEX IF NOT EXISTS user_invites_org_idx ON user_invites(org_id)',
    `CREATE TABLE IF NOT EXISTS identity_audit (
  id text PRIMARY KEY,
  at text NOT NULL,
  actor_kind text NOT NULL,
  actor_id text NOT NULL,
  action text NOT NULL,
  result text NOT NULL,
  reason text
)`,
    `CREATE TABLE IF NOT EXISTS identity_links (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_user_id text NOT NULL,
  display_name text,
  handle text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (user_id, provider)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS identity_links_identity_unique
  ON identity_links(provider, provider_user_id)`,
    `CREATE TABLE IF NOT EXISTS identity_link_codes (
  code_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  expires_at text NOT NULL,
  created_at text NOT NULL
)`,
    'CREATE INDEX IF NOT EXISTS identity_link_codes_expiry_idx ON identity_link_codes(expires_at)',
  ],
};

const IDENTITY_SINGLETON_MIGRATION: PostgresMigration = {
  version: '0002_identity_singleton',
  statements: [
    `CREATE TABLE IF NOT EXISTS identity_singleton (
  name text PRIMARY KEY,
  value text NOT NULL
)`,
  ],
};

const IDENTITY_HOST_ADMIN_MIGRATION: PostgresMigration = {
  version: '0003_identity_host_admin',
  statements: [
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS is_host_admin integer NOT NULL DEFAULT 0',
    `UPDATE users
SET is_host_admin = 1
WHERE id = (
  SELECT id FROM users ORDER BY created_at ASC, id ASC LIMIT 1
)
  AND NOT EXISTS (SELECT 1 FROM users WHERE is_host_admin = 1)`,
  ],
};

const IDENTITY_SECURITY_MIGRATION: PostgresMigration = {
  version: '0004_identity_security',
  statements: [
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_pending_secret text',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret text',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled integer NOT NULL DEFAULT 0',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_backup_hashes text',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_counter integer',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS lock_pin_hash text',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS lock_timeout_sec integer',
    `CREATE TABLE IF NOT EXISTS two_factor_challenges (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL,
  expires_at text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  created_at text NOT NULL
)`,
    'CREATE INDEX IF NOT EXISTS two_factor_challenges_user_idx ON two_factor_challenges(user_id)',
  ],
};

const IDENTITY_SCHEMA_MIGRATIONS: readonly PostgresMigration[] = [
  IDENTITY_SCHEMA_MIGRATION,
  IDENTITY_SINGLETON_MIGRATION,
  IDENTITY_HOST_ADMIN_MIGRATION,
  IDENTITY_SECURITY_MIGRATION,
];

export async function migrateIdentitySchema(database: Kysely<IdentityDB>): Promise<void> {
  await runPostgresMigrations(
    database,
    'identity_schema_migrations',
    IDENTITY_MIGRATION_LOCK_NAME,
    IDENTITY_SCHEMA_MIGRATIONS,
  );
}
