import { CREATE_KNOWLEDGE_SQL } from './org-sql.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

export function migrateKnowledgeChunksEmbedModel(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(knowledge_chunks)').map((col) => col.name));
  if (present.size > 0 && !present.has('embed_model')) {
    exec('ALTER TABLE knowledge_chunks ADD COLUMN embed_model TEXT');
  }
}

const KNOWLEDGE_ORG_TABLES = [
  'knowledge_chunks',
  'knowledge_roots',
  'knowledge_settings',
  'knowledge_files',
  'knowledge_index_state',
] as const;

const KNOWLEDGE_ORG_INDEXES = [
  'CREATE UNIQUE INDEX IF NOT EXISTS knowledge_chunks_org_id_uq ON knowledge_chunks(org_id, id)',
  'CREATE UNIQUE INDEX IF NOT EXISTS knowledge_roots_org_source_path_uq ON knowledge_roots(org_id, source_id, path)',
  'CREATE UNIQUE INDEX IF NOT EXISTS knowledge_settings_org_source_uq ON knowledge_settings(org_id, source_id)',
  'CREATE UNIQUE INDEX IF NOT EXISTS knowledge_files_org_source_uri_uq ON knowledge_files(org_id, source_id, uri)',
  'CREATE UNIQUE INDEX IF NOT EXISTS knowledge_index_state_org_source_uq ON knowledge_index_state(org_id, source_id)',
] as const;

function migrateKnowledgeOrgColumns(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  orgId: string,
): void {
  const scoped = `'${orgId.replaceAll("'", "''")}'`;
  for (const table of KNOWLEDGE_ORG_TABLES) {
    const columns = all(`PRAGMA table_info(${table})`);
    if (columns.length === 0) {
      continue;
    }
    if (!columns.some((column) => column.name === 'org_id')) {
      exec(`ALTER TABLE ${table} ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
    }
    const missing = all(`SELECT 1 FROM ${table} WHERE org_id = '' OR org_id IS NULL LIMIT 1`);
    if (missing.length > 0) {
      exec(`UPDATE ${table} SET org_id = ${scoped} WHERE org_id = '' OR org_id IS NULL`);
    }
  }
}

export function ensureKnowledgeSchema(
  exec: (sql: string) => void,
  all: ((sql: string) => ColumnInfo[]) | undefined,
  orgId: string,
): void {
  if (all && orgId !== '') {
    migrateKnowledgeOrgColumns(exec, all, orgId);
  }
  exec(CREATE_KNOWLEDGE_SQL);
  if (all && orgId !== '') {
    migrateKnowledgeChunksEmbedModel(exec, all);
    for (const statement of KNOWLEDGE_ORG_INDEXES) {
      exec(statement);
    }
  }
}
