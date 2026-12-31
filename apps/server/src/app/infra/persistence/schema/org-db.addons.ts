export interface OrgAddonsTable {
  org_id: string;
  addon_id: string;
  version: string;
  enabled: number;
  grants_json: string;
  grants_digest: string;
  config_json: string;
  health: string;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface AddonConfigTable {
  org_id: string;
  addon_id: string;
  values_json: string;
  updated_at: string;
}

export interface AddonBindingsTable {
  org_id: string;
  addon_id: string;
  connection_id: string;
  account_id: string;
  created_at: string;
}

export interface AddonJobStateTable {
  org_id: string;
  addon_id: string;
  job_id: string;
  next_run_at: number | null;
  last_run_at: number | null;
  last_status: string | null;
  enabled: number;
}

export interface AddonTriggerInstancesTable {
  id: string;
  org_id: string;
  addon_id: string;
  trigger_id: string;
  label: string;
  config_json: string;
  instructions: string;
  target_json: string;
  enabled: number;
  once: boolean | number;
  archived_at: string | null;
  archived_from_enabled: boolean | number;
  client_key: string | null;
  created_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface AddonTriggerFiresTable {
  org_id: string;
  instance_id: string;
  run_key: string;
  fired_at: number;
  outcome: string | null;
  reason: string | null;
  run_id: string | null;
  title: string | null;
  summary: string | null;
}

export interface AddonTriggerScriptRunsTable {
  id: string;
  org_id: string;
  instance_id: string;
  addon_id: string;
  stage: string;
  run_id: string | null;
  status: string;
  exit_code: number | null;
  duration_ms: number;
  cwd: string;
  gate_verdict: string | null;
  summary: string | null;
  stdout_tail: string;
  stderr_tail: string;
  created_at: string;
}

export interface AddonTriggerPendingPostsTable {
  run_id: string;
  org_id: string;
  instance_id: string;
  addon_id: string;
  cwd: string;
  post_json: string;
  context_json: string;
  created_at: string;
}

export interface AddonTriggerDeferredPostsTable {
  item_id: string;
  org_id: string;
  input_json: string;
  created_at: string;
}

export interface AddonTransportBindingsTable {
  org_id: string;
  addon_id: string;
  provider: string;
  external_chat_id: string;
  thread_id: string;
  created_at: string;
}

export interface AddonTransportSessionsTable {
  org_id: string;
  addon_id: string;
  provider: string;
  external_chat_id: string;
  thread_id: string;
  run_id: string;
  draft: string;
  last_seq: number;
  message_id: string | null;
  status: string;
  ask_id: string | null;
  ask_options_json: string | null;
  created_at: string;
  updated_at: string;
}

export interface AddonTransportOutboundTable {
  org_id: string;
  addon_id: string;
  message_id: string;
  created_at: string;
}

export interface AddonWorkerLeasesTable {
  org_id: string;
  addon_id: string;
  worker_id: string;
  holder_id: string;
  epoch: number;
  expires_at: string;
  updated_at: string;
}

export interface AddonTables {
  org_addons: OrgAddonsTable;
  addon_config: AddonConfigTable;
  addon_bindings: AddonBindingsTable;
  addon_job_state: AddonJobStateTable;
  addon_trigger_instances: AddonTriggerInstancesTable;
  addon_trigger_fires: AddonTriggerFiresTable;
  addon_trigger_script_runs: AddonTriggerScriptRunsTable;
  addon_trigger_pending_posts: AddonTriggerPendingPostsTable;
  addon_trigger_deferred_posts: AddonTriggerDeferredPostsTable;
  addon_transport_bindings: AddonTransportBindingsTable;
  addon_transport_sessions: AddonTransportSessionsTable;
  addon_transport_outbound: AddonTransportOutboundTable;
  addon_worker_leases: AddonWorkerLeasesTable;
}
