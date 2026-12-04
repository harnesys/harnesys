import { sql } from 'kysely';
import {
  type BackfillModelCoords,
  backfillAgentGraphModels,
} from '../../../application/agents/agent-graph-backfill.ts';
import type { PostgresMigration } from './postgres-migration-runner.ts';

export const POSTGRES_GRAPH_MODELS_MIGRATION_VERSION = '0052_graph_models';

export const ORG_GRAPH_MODELS_MIGRATIONS: readonly PostgresMigration[] = [
  {
    version: POSTGRES_GRAPH_MODELS_MIGRATION_VERSION,
    statements: [],
    run: async (db) => {
      const columns = await sql<{ column_name: string }>`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_name = 'agents'
      `.execute(db);
      if (!columns.rows.some((row) => row.column_name === 'model')) {
        return;
      }
      const models = new Map<string, BackfillModelCoords>();
      const modelRows = await sql<{ id: string; provider: string; model: string }>`
        SELECT m.id AS id, p.name AS provider, m.name AS model
        FROM llm_models m
        JOIN llm_providers p ON p.id = m.provider_id
      `.execute(db);
      for (const row of modelRows.rows) {
        models.set(row.id, { provider: row.provider, model: row.model });
      }
      const agents = await sql<{ id: string; model: string; config: string }>`
        SELECT id, model, config FROM agents
      `.execute(db);
      for (const agent of agents.rows) {
        const result = backfillAgentGraphModels(
          { modelId: agent.model, config: parseObject(agent.config) },
          models,
        );
        await sql`
          UPDATE agents SET config = ${JSON.stringify(result.config)} WHERE id = ${agent.id}
        `.execute(db);
      }
      await sql`ALTER TABLE agents DROP COLUMN model`.execute(db);
    },
  },
];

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
