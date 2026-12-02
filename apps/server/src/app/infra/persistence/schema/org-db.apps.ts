export interface AppsTable {
  id: string;
  org_id: string;
  kind: string;
  label: string;
  status: string;
  last_error: string | null;
  values_json: string;
  secret_fields_json: string;
  metadata_json: string;
  verified_at: number | null;
  created_at: string;
  updated_at: string;
}

export interface AppAccountsTable {
  id: string;
  org_id: string;
  app_id: string | null;
  kind: string;
  external_account_id: string;
  partition: string;
  label: string;
  status: string;
  last_error: string | null;
  scopes_json: string;
  expires_at: number | null;
  config_json: string;
  secret_fields_json: string;
  metadata_json: string;
  verified_at: number | null;
  created_at: string;
  updated_at: string;
}

export interface BrowserCredentialsTable {
  id: string;
  org_id: string;
  name: string;
  login_url: string;
  username: string;
  username_selector: string;
  password_selector: string;
  submit_selector: string;
  pre_login_selector: string | null;
  success_url_path_prefix: string;
  success_cookie_name: string | null;
  success_selector: string | null;
  challenge_code_selector: string | null;
  challenge_submit_selector: string | null;
  egress_hosts: string;
  status: string;
  failure_count: number;
  locked_until: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface BrowserLoginAttemptsTable {
  id: string;
  org_id: string;
  credential_id: string;
  run_id: string | null;
  thread_id: string | null;
  status: string;
  expires_at: string;
  created_at: string;
}
