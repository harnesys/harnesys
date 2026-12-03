import type { Generated } from 'kysely';

export interface AgentsTable {
  org_id: string;
  id: string;
  name: string;
  role: string;
  instructions: string;
  model: string;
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

export interface DepartmentMembersTable {
  org_id: string;
  department_id: string;
  actor_id: string;
  role: string;
  is_primary: Generated<number>;
  joined_at: string;
}
