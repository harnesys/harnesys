import type { Generated } from 'kysely';

export interface ApprovalsTable {
  id: string;
  org_id: string;
  run_id: string;
  agent_id: string;
  thread_id: string | null;
  interrupt_id: string;
  kind: string;
  question: string;
  options: string;
  context: Generated<string>;
  status: Generated<string>;
  decided_by: string | null;
  decided_at: string | null;
  decision_seq: Generated<number>;
  resume_state: Generated<string>;
  created_at: string;
  target_actor_id: string | null;
  decided_by_actor_id: string | null;
  archived_at: string | null;
}

export interface ModePresetsTable {
  org_id: string;
  id: string;
  name: string;
  description: Generated<string>;
  instructions: Generated<string>;
  skills_json: Generated<string>;
  tools_json: Generated<string>;
  packs_json: Generated<string>;
  disabled_tools_json: Generated<string>;
  exposure_json: Generated<string>;
  permissions_json: Generated<string>;
  builtin: Generated<number>;
  installed_by_default: Generated<number>;
  created_at: string;
  updated_at: string;
}
