import { DEFAULT_MEMORY_POLICY, type MemoryPolicy } from '@harnesys/contracts';
import type { MemoryScopeId, SemanticMemoryPort, SemanticScope } from '../../ports/memory.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { decorate, refOf, targetOf } from './semantic-tool-helpers.ts';
import type { MemoryGetInput, MemoryListInput, MemorySearchInput } from './semantic-tool-inputs.ts';
import { memorySummaryOf } from './summary.ts';

const EMPTY_SEARCH_HINT = 'no relevant memories; try different words';
const PROMOTED_SEARCH_HINT =
  'matching memory was promoted into agent instructions; check the instructions instead';

export interface SemanticReadToolsParams {
  port: SemanticMemoryPort;
  resolveScope: () => MemoryScopeId;
  policy?: MemoryPolicy;
}

function queryTermsOf(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((term) => term.length >= 2);
}

async function promotedHintOf(
  port: SemanticMemoryPort,
  scopeId: MemoryScopeId,
  scope: SemanticScope | undefined,
  query: string,
): Promise<string | undefined> {
  const records = await port.list(scopeId, {
    includeArchived: true,
    ...(scope === undefined ? {} : { scope }),
  });
  const promoted = records.filter(
    (record) =>
      record.promotedAt !== null &&
      record.promotedAt !== undefined &&
      record.archivedAt == null &&
      record.supersededBy == null,
  );
  if (promoted.length === 0) {
    return undefined;
  }
  const terms = queryTermsOf(query);
  const matched = promoted.filter((record) => {
    const haystack = `${record.key ?? ''}\n${record.text}`.toLowerCase();
    return terms.some((term) => haystack.includes(term));
  });
  if (matched.length > 0) {
    return PROMOTED_SEARCH_HINT;
  }
  return undefined;
}

function policyNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' ? value : fallback;
}

function policyFlag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function createSemanticReadTools(params: SemanticReadToolsParams): ToolDefinition[] {
  const { port, resolveScope, policy } = params;
  return [
    tool('memory_list', {
      group: 'memory',
      description:
        'List curated semantic memory facts for this agent scope. compact returns curation rows only (id, key, size, updatedAt, accessCount, embedding state, first line) instead of full texts — prefer it for hygiene work. Archived, superseded, and promoted facts are hidden unless includeArchived is true.',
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
        'Promoted facts are hidden because they already live in agent instructions; when a search misses and the query matches a promoted fact, the hint points to it instead of retrying. ' +
        'Use memory_get with the returned key or id when you need the full text. Vector search is used when an embedding model is configured; otherwise ranking falls back to lexical match plus recency and access count.',
      input: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query' },
          k: {
            type: 'integer',
            minimum: 1,
            maximum: 50,
            description: 'Max results, default from agent policy (10)',
          },
          minScore: {
            type: 'number',
            minimum: 0,
            maximum: 1,
            description: 'Minimum cosine similarity, overrides agent policy',
          },
          scope: { type: 'string', enum: ['session', 'long'], description: 'Filter by scope' },
        },
        required: ['query'],
        additionalProperties: false,
      },
      sideEffect: 'read',
      async execute(input, ctx) {
        const parsed = input as MemorySearchInput;
        const query = parsed.query?.trim() ?? '';
        if (query === '') {
          throw new Error('query is empty');
        }
        const defaultK = policyNumber(policy?.searchDefaultK, DEFAULT_MEMORY_POLICY.searchDefaultK);
        const minScore =
          parsed.minScore ??
          policyNumber(policy?.searchMinScore, DEFAULT_MEMORY_POLICY.searchMinScore);
        const topRatio = policyNumber(policy?.searchTopRatio, DEFAULT_MEMORY_POLICY.searchTopRatio);
        const touchAccess = policyFlag(
          policy?.accessTouchOnSearch,
          DEFAULT_MEMORY_POLICY.accessTouchOnSearch,
        );
        const retrievalLog = policyFlag(policy?.retrievalLog, DEFAULT_MEMORY_POLICY.retrievalLog);
        const records = await port.search(resolveScope(), {
          query,
          topK: parsed.k ?? defaultK,
          minScore,
          topRatio,
          touchAccess,
          retrievalLog,
          ...(ctx?.runId === undefined ? {} : { runId: ctx.runId }),
          decayHalfLifeDays: policyNumber(
            policy?.decayHalfLifeDays,
            DEFAULT_MEMORY_POLICY.decayHalfLifeDays,
          ),
          lexicalWeight: policyNumber(
            policy?.searchLexicalWeight,
            DEFAULT_MEMORY_POLICY.searchLexicalWeight,
          ),
          relevanceWeight: policyNumber(
            policy?.searchRelevanceWeight,
            DEFAULT_MEMORY_POLICY.searchRelevanceWeight,
          ),
          ...(parsed.scope === undefined ? {} : { scope: parsed.scope }),
        });
        const results = records.map(memorySummaryOf);
        const emptyHint = policyFlag(
          policy?.searchEmptyHint,
          DEFAULT_MEMORY_POLICY.searchEmptyHint,
        );
        if (results.length === 0 && emptyHint) {
          const promotedHint = await promotedHintOf(port, resolveScope(), parsed.scope, query);
          return { query, count: 0, results, hint: promotedHint ?? EMPTY_SEARCH_HINT };
        }
        return { query, count: results.length, results };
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
      async execute(input, ctx) {
        const parsed = input as MemoryGetInput;
        const target = targetOf(parsed);
        const touchAccess = policyFlag(
          policy?.accessTouchOnGet,
          DEFAULT_MEMORY_POLICY.accessTouchOnGet,
        );
        const retrievalLog = policyFlag(policy?.retrievalLog, DEFAULT_MEMORY_POLICY.retrievalLog);
        const record = await port.get(resolveScope(), target, {
          touchAccess,
          retrievalLog,
          ...(ctx?.runId === undefined ? {} : { runId: ctx.runId }),
        });
        if (record === null) {
          throw new Error(`memory fact not found: ${refOf(parsed)}`);
        }
        return decorate(record);
      },
    }),
  ];
}
