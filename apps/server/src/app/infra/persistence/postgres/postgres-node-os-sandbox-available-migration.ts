import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_NODE_OS_SANDBOX_AVAILABLE_MIGRATION: PostgresMigration = {
  version: '0106_node_os_sandbox_available',
  statements: [
    `ALTER TABLE nodes
      ADD COLUMN IF NOT EXISTS os_sandbox_available boolean`,
  ],
};
