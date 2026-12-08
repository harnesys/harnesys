import type { Generated } from 'kysely';

export interface AgentsTable {
  org_id: string;
  id: string;
  name: string;
  role: string;
  instructions: string;
  config: Generated<string>;
  budget_usd_daily: number | null;
  level: Generated<string>;
  parent_id: string | null;
  owner_actor_id: string | null;
  placement: Generated<string>;
  execution_profile_id: string | null;
  status: Generated<string>;
  created_at: string;
  updated_at: string;
}

export interface AgentChangesTable {
  org_id: string;
  id: string;
  agent_id: string;
  actor_kind: string;
  actor_id: string;
  run_id: string | null;
  thread_id: string | null;
  operation: string;
  status: string;
  reason: string;
  diff_json: string;
  capability_delta_json: string;
  approval_id: string | null;
  expires_at: string | null;
  requested_at: string;
  applied_at: string | null;
  reverted_at: string | null;
}

export interface DepartmentsTable {
  org_id: string;
  id: string;
  name: string;
  kind: Generated<string>;
  description: Generated<string>;
  parent_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgentOwnerBackfillStateTable {
  org_id: string;
  status: string;
  reason: string | null;
  active_people: number;
  owner_candidates: number;
  updated_agents: number;
  decided_at: string;
}

export interface TeamBootstrapRunsTable {
  id: string;
  org_id: string;
  status: string;
  detail: string | null;
  created_at: string;
  finished_at: string | null;
}

export interface DepartmentMembersTable {
  org_id: string;
  department_id: string;
  actor_id: string;
  role: string;
  is_primary: Generated<number>;
  joined_at: string;
}
