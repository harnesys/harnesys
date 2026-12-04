import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { applyGraphModelsMigration } from './org-migrations.graph-models.ts';

describe('graph models migration', () => {
  test('moves the agent model and sampling into graph nodes and drops the column', () => {
    const sqlite = new Database(':memory:');
    sqlite.exec(`
      CREATE TABLE llm_providers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL
      );
      CREATE TABLE llm_models (
        id TEXT PRIMARY KEY,
        provider_id TEXT NOT NULL,
        name TEXT NOT NULL
      );
      CREATE TABLE agents (
        id TEXT PRIMARY KEY,
        model TEXT NOT NULL,
        config TEXT NOT NULL
      );
    `);
    sqlite.run("INSERT INTO llm_providers (id, name) VALUES ('provider-1', 'openai')");
    sqlite.run(
      "INSERT INTO llm_models (id, provider_id, name) VALUES ('model-1', 'provider-1', 'gpt-4o')",
    );
    sqlite.run('INSERT INTO agents (id, model, config) VALUES (?, ?, ?)', [
      'agent-1',
      'model-1',
      JSON.stringify({
        effort: 'high',
        generation: {
          temperature: 0.2,
          contextWindowTokens: 1000,
          providerRetryAttempts: 3,
        },
        graphJson: {
          nodes: {
            think: { type: 'llm:generate', prompt: 'main' },
            route: { type: 'control:route', routes: [] },
          },
          edges: [],
          layout: { rankdir: 'TB', positions: {} },
        },
      }),
    ]);

    applyGraphModelsMigration(sqlite);

    const row = sqlite.query('SELECT config FROM agents WHERE id = ?').get('agent-1') as {
      config: string;
    };
    const config = JSON.parse(row.config) as Record<string, unknown>;
    const graph = config.graphJson as {
      primary: string;
      layout: unknown;
      nodes: Record<string, { model?: unknown }>;
    };
    expect(graph.primary).toBe('think');
    expect(graph.layout).toEqual({ rankdir: 'TB', positions: {} });
    expect(graph.nodes.think?.model).toEqual({
      provider: 'openai',
      model: 'gpt-4o',
      effort: 'high',
      generation: { temperature: 0.2, contextWindowTokens: 1000 },
    });
    expect(graph.nodes.route?.model).toEqual({
      provider: 'openai',
      model: 'gpt-4o',
      effort: 'high',
      generation: { temperature: 0.2, contextWindowTokens: 1000 },
    });
    expect(config.generation).toEqual({ providerRetryAttempts: 3 });
    expect(config.effort).toBeUndefined();
    const columns = sqlite.query('PRAGMA table_info(agents)').all() as Array<{ name: string }>;
    expect(columns.some((column) => column.name === 'model')).toBe(false);
  });
});
