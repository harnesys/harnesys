import type { Generated } from 'kysely';

export interface EscalationPoliciesTable {
  id: string;
  org_id: string;
  department_id: string | null;
  board_id: string | null;
  name: string;
  event: string;
  status_keys: string | null;
  enabled: number;
  effective_from: string;
  created_at: string;
  updated_at: string;
}

export interface EscalationSeedStateTable {
  org_id: string;
  seeded_at: string;
}

export interface EscalationStepsTable {
  id: string;
  org_id: string;
  policy_id: string;
  position: number;
  after_minutes: number;
  target_kind: string;
  target_id: string | null;
  action_kind: string;
  action_config: Generated<string>;
}

export interface EscalationEventsTable {
  id: string;
  org_id: string;
  policy_id: string;
  policy_name: string;
  step_id: string;
  step_position: number;
  subject_kind: string;
  subject_id: string;
  anchor_at: string;
  state: string;
  attempts: number;
  action_kind: string;
  target_actor_id: string | null;
  detail: string | null;
  last_error: string | null;
  claimed_at: string;
  finished_at: string | null;
}
