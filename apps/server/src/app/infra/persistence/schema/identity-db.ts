import type { ColumnType } from 'kysely';

export interface UsersTable {
  id: string;
  login: string;
  name: string;
  avatar: string | null;
  color: string | null;
  password_hash: string;
  is_host_admin: number;
  totp_pending_secret: ColumnType<
    string | null,
    string | null | undefined,
    string | null | undefined
  >;
  totp_secret: ColumnType<string | null, string | null | undefined, string | null | undefined>;
  totp_enabled: ColumnType<number, number | undefined, number | undefined>;
  totp_backup_hashes: ColumnType<
    string | null,
    string | null | undefined,
    string | null | undefined
  >;
  totp_last_counter: ColumnType<
    number | null,
    number | null | undefined,
    number | null | undefined
  >;
  lock_pin_hash: ColumnType<string | null, string | null | undefined, string | null | undefined>;
  lock_timeout_sec: ColumnType<number | null, number | null | undefined, number | null | undefined>;
  created_at: string;
  updated_at: string;
}

export interface TwoFactorChallengesTable {
  token_hash: string;
  user_id: string;
  expires_at: string;
  attempts: number;
  created_at: string;
}

export interface MembershipsTable {
  user_id: string;
  org_id: string;
  capabilities_json: string;
  updated_at: string;
}

export interface SessionsTable {
  id: string;
  family_id: string;
  user_id: string;
  org_id: string;
  refresh_hash: string;
  access_hash: string;
  created_at: string;
  last_used_at: string;
  expires_at: string;
  absolute_expires_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
}

export interface ConsumedRefreshesTable {
  refresh_hash: string;
  family_id: string;
  consumed_at: string;
}

export interface LoginAttemptsTable {
  login: string;
  at: string;
}

export interface IdentityAuditTable {
  id: string;
  at: string;
  actor_kind: string;
  actor_id: string;
  action: string;
  result: string;
  reason: string | null;
}

export interface IdentityLinksTable {
  user_id: string;
  provider: string;
  provider_user_id: string;
  display_name: string | null;
  handle: string | null;
  created_at: string;
  updated_at: string;
}

export interface IdentityLinkCodesTable {
  code_hash: string;
  user_id: string;
  provider: string;
  expires_at: string;
  created_at: string;
}

export interface IdentitySingletonTable {
  name: string;
  value: string;
}

export interface UserInvitesTable {
  id: string;
  org_id: string;
  code: string | null;
  code_hash: string;
  capabilities_json: string;
  created_at: string | null;
  expires_at: string;
  used_at: string | null;
  created_by: string;
}

export interface IdentityDB {
  users: UsersTable;
  memberships: MembershipsTable;
  sessions: SessionsTable;
  consumed_refreshes: ConsumedRefreshesTable;
  login_attempts: LoginAttemptsTable;
  identity_audit: IdentityAuditTable;
  identity_links: IdentityLinksTable;
  identity_link_codes: IdentityLinkCodesTable;
  identity_singleton: IdentitySingletonTable;
  user_invites: UserInvitesTable;
  two_factor_challenges: TwoFactorChallengesTable;
}
