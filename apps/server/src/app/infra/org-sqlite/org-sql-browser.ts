import type { ColumnInfo } from './org-sql-usage.ts';

export const CREATE_BROWSER_CREDENTIALS_SQL = `
CREATE TABLE IF NOT EXISTS browser_credentials (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  login_url TEXT NOT NULL,
  username TEXT NOT NULL,
  username_selector TEXT NOT NULL,
  password_selector TEXT NOT NULL,
  submit_selector TEXT NOT NULL,
  pre_login_selector TEXT,
  success_url_path_prefix TEXT NOT NULL DEFAULT '/',
  success_cookie_name TEXT,
  success_selector TEXT,
  challenge_code_selector TEXT,
  challenge_submit_selector TEXT,
  egress_hosts TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unverified',
  failure_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS browser_credentials_org_name
  ON browser_credentials(org_id, name);
`;

export function migrateBrowserCredentialPreLoginColumn(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  const present = new Set(all('PRAGMA table_info(browser_credentials)').map((col) => col.name));
  if (!present.has('pre_login_selector')) {
    exec(`ALTER TABLE browser_credentials ADD COLUMN pre_login_selector TEXT`);
  }
}

export const CREATE_BROWSER_LOGIN_ATTEMPTS_SQL = `
CREATE TABLE IF NOT EXISTS browser_login_attempts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT '',
  credential_id TEXT NOT NULL,
  run_id TEXT,
  thread_id TEXT,
  status TEXT NOT NULL DEFAULT 'waiting',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

export function migrateBrowserLoginAttemptsOrgId(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
  orgId = '',
): void {
  if (!all) {
    return;
  }
  const present = new Set(all('PRAGMA table_info(browser_login_attempts)').map((col) => col.name));
  if (present.size === 0) {
    return;
  }
  if (!present.has('org_id')) {
    exec(`ALTER TABLE browser_login_attempts ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
  }
  if (orgId === '') {
    return;
  }
  exec(
    `UPDATE browser_login_attempts SET org_id = '${orgId.replaceAll("'", "''")}' WHERE org_id = ''`,
  );
}

export function ensureBrowserSchema(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
  orgId = '',
): void {
  exec(CREATE_BROWSER_CREDENTIALS_SQL);
  migrateBrowserCredentialPreLoginColumn(exec, all);
  exec(CREATE_BROWSER_LOGIN_ATTEMPTS_SQL);
  migrateBrowserLoginAttemptsOrgId(exec, all, orgId);
}
