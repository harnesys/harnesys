import type { MemoryScopeId, SemanticMemoryPort } from '../../ports/memory.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { decorate, refOf, targetOf } from './semantic-tool-helpers.ts';
import type { MemoryGetInput, MemoryListInput, MemorySearchInput } from './semantic-tool-inputs.ts';
import { memorySummaryOf } from './summary.ts';

export interface SemanticReadToolsParams {
  port: SemanticMemoryPort;
  resolveScope: () => MemoryScopeId;
}

export function createSemanticReadTools(params: SemanticReadToolsParams): ToolDefinition[] {
  const { port, resolveScope } = params;
  return [
    tool('memory_list', {
      group: 'memory',
      description:
        'List curated semantic memory facts for this agent scope. compact returns curation rows only (id, key, size, updatedAt, accessCount, embedding state, first line) instead of full texts — prefer it for hygiene work. Archived and superseded facts are hidden unless includeArchived is true.',
      input: {
        type: 'object',
        properties: {
          scope: { type: 'string', enum: ['session', 'long'], description: 'Filter by scope' },
          limit: { type: 'integer', minimum: 1, description: 'Max rows' },
          compact: {
            type: 'boolean',
            description: 'Return compact curation rows without full texts',
          },
          includeArchived: {
            type: 'boolean',
            description: 'Include archived and superseded facts',
          },
        },
        additionalProperties: false,
      },
      sideEffect: 'read',
      async execute(input) {
        const parsed = input as MemoryListInput;
        const records = await port.list(resolveScope(), {
          scope: parsed.scope,
          limit: parsed.limit,
          includeArchived: parsed.includeArchived === true,
        });
        return parsed.compact === true ? records.map(memorySummaryOf) : records.map(decorate);
      },
    }),
    tool('memory_search', {
      group: 'memory',
      description:
        'Search curated semantic memory by query and return the best matching facts as compact rows (id, key, size, updatedAt, accessCount, embedding state, first line). ' +
        'Use memory_get with the returned key or id when you need the full text. Vector search is used when an embedding model is configured; otherwise ranking falls back to lexical match plus recency and access count.',
      input: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query' },
          k: { type: 'integer', minimum: 1, maximum: 50, description: 'Max results, default 10' },
          scope: { type: 'string', enum: ['session', 'long'], description: 'Filter by scope' },
        },
        required: ['query'],
        additionalProperties: false,
      },
      sideEffect: 'read',
      async execute(input) {
        const parsed = input as MemorySearchInput;
        const query = parsed.query?.trim() ?? '';
        if (query === '') {
          throw new Error('query is empty');
        }
        const records = await port.search(resolveScope(), {
          query,
          topK: parsed.k ?? 10,
          ...(parsed.scope === undefined ? {} : { scope: parsed.scope }),
        });
        return { query, count: records.length, results: records.map(memorySummaryOf) };
      },
    }),
    tool('memory_get', {
      group: 'memory',
      description:
        'Read one curated semantic memory fact in full by id or key. Pass scope when a key exists in both session and long memory.',
      input: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Memory record id' },
          key: { type: 'string', description: 'Memory record key' },
          scope: { type: 'string', enum: ['session', 'long'], description: 'Scope for key lookup' },
        },
        additionalProperties: false,
      },
      sideEffect: 'read',
      async execute(input) {
        const parsed = input as MemoryGetInput;
        const target = targetOf(parsed);
        const record = await port.get(resolveScope(), target);
        if (record === null) {
          throw new Error(`memory fact not found: ${refOf(parsed)}`);
        }
        return decorate(record);
      },
    }),
  ];
}
