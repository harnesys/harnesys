import type { PostgresMigration } from './postgres-migration-runner.ts';

const ESCALATION_POLICY_ORG_EVENT_INDEX_DDL = `CREATE UNIQUE INDEX IF NOT EXISTS escalation_policies_org_event
  ON escalation_policies(org_id, event) WHERE department_id IS NULL AND event != 'issue.status_aged'`;

const ESCALATION_POLICY_DEPT_EVENT_INDEX_DDL = `CREATE UNIQUE INDEX IF NOT EXISTS escalation_policies_dept_event
  ON escalation_policies(org_id, department_id, event) WHERE department_id IS NOT NULL AND event != 'issue.status_aged'`;

export const ORG_ESCALATION_STATUS_AGED_MIGRATION: PostgresMigration = {
  version: '0068_escalation_status_aged',
  statements: [
    'ALTER TABLE escalation_policies ADD COLUMN IF NOT EXISTS status_keys text',
    'ALTER TABLE escalation_policies ADD COLUMN IF NOT EXISTS board_id text',
    `DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'escalation_policies_board_fkey'
      AND conrelid = 'escalation_policies'::regclass
  ) THEN
    ALTER TABLE escalation_policies
      ADD CONSTRAINT escalation_policies_board_fkey
      FOREIGN KEY (org_id, board_id)
      REFERENCES issue_boards(org_id, id) ON DELETE CASCADE;
  END IF;
END $$`,
    'DROP INDEX IF EXISTS escalation_policies_org_event',
    ESCALATION_POLICY_ORG_EVENT_INDEX_DDL,
    'DROP INDEX IF EXISTS escalation_policies_dept_event',
    ESCALATION_POLICY_DEPT_EVENT_INDEX_DDL,
  ],
};
