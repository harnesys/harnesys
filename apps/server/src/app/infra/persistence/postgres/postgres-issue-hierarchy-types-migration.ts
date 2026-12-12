import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_ISSUE_HIERARCHY_TYPES_MIGRATION: PostgresMigration = {
  version: '0072_issue_hierarchy_types',
  statements: [
    'ALTER TABLE issues DROP CONSTRAINT IF EXISTS issues_type_check',
    `ALTER TABLE issues ADD CONSTRAINT issues_type_check CHECK (type IN ('initiative', 'epic', 'story', 'task', 'bug', 'research', 'feature', 'improvement', 'review'))`,
  ],
};
