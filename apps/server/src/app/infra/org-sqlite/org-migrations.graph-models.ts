import type { Database } from 'bun:sqlite';
import {
  type BackfillModelCoords,
  backfillAgentGraphModels,
} from '../../application/agents/agent-graph-backfill.ts';

export const GRAPH_MODELS_MIGRATION_VERSION = '0052_graph_models';

interface AgentRow {
  id: string;
  model: string;
  config: string;
}

interface ModelRow {
  id: string;
  provider: string;
  model: string;
}

export function applyGraphModelsMigration(sqlite: Database): void {
  const columns = sqlite.query('PRAGMA table_info(agents)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'model')) {
    return;
  }
  const models = new Map<string, BackfillModelCoords>();
  if (tableExists(sqlite, 'llm_models') && tableExists(sqlite, 'llm_providers')) {
    const modelRows = sqlite
      .query(
        `SELECT m.id AS id, p.name AS provider, m.name AS model
         FROM llm_models m
         JOIN llm_providers p ON p.id = m.provider_id`,
      )
      .all() as ModelRow[];
    for (const row of modelRows) {
      models.set(row.id, { provider: row.provider, model: row.model });
    }
  }
  const agents = sqlite.query('SELECT id, model, config FROM agents').all() as AgentRow[];
  const update = sqlite.prepare('UPDATE agents SET config = ? WHERE id = ?');
  for (const agent of agents) {
    const result = backfillAgentGraphModels(
      { modelId: agent.model, config: parseObject(agent.config) },
      models,
    );
    update.run(JSON.stringify(result.config), agent.id);
  }
  sqlite.exec('ALTER TABLE agents DROP COLUMN model');
}

function tableExists(sqlite: Database, table: string): boolean {
  const row = sqlite
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table) as { name: string } | null;
  return row !== null;
}

function parseObject(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    return {};
  }
  return {};
}
