export interface GuardFindingsTable {
  id: string;
  org_id: string;
  ts: string;
  seam: string;
  action: string;
  planned_action: string | null;
  dry_run: number;
  released_at: string | null;
  agent_id: string | null;
  thread_id: string | null;
  run_id: string | null;
  tool: string | null;
  origin: string | null;
  label: string | null;
  score: number | null;
  skipped: string | null;
  signals_json: string;
  hits_json: string;
  line: number | null;
  excerpt: string | null;
  content_hash: string;
  usage_id: string | null;
  model: string | null;
  model_id: string | null;
  rubric_hash: string | null;
}

export interface GuardTables {
  guard_findings: GuardFindingsTable;
  guard_releases: GuardReleasesTable;
  guard_verdicts: GuardVerdictsTable;
}

export interface GuardVerdictsTable {
  org_id: string;
  content_hash: string;
  profile_hash: string;
  label: string;
  score: number;
  model: string | null;
  created_at: string;
  expires_at: string;
}

export interface GuardReleasesTable {
  org_id: string;
  content_hash: string;
  finding_id: string | null;
  released_at: string;
  released_by: string | null;
  seam: string | null;
  label: string | null;
  score: number | null;
  tool: string | null;
}
