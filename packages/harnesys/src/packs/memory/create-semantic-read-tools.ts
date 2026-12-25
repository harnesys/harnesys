import { DEFAULT_MEMORY_POLICY, type MemoryPolicy } from '@harnesys/contracts';
import type { MemoryScopeId, SemanticMemoryPort, SemanticScope } from '../../ports/memory.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { decorate, refOf, targetOf } from './semantic-tool-helpers.ts';
import type { MemoryGetInput, MemoryListInput, MemorySearchInput } from './semantic-tool-inputs.ts';
import { memorySummaryOf } from './summary.ts';

const EMPTY_SEARCH_HINT = 'no relevant memories; try different words';
const PROMOTED_SEARCH_HINT =
  'matching memory was promoted into agent instructions; check the instructions instead';

export const MEMORY_READ_ACTIONS = ['search', 'get', 'list'] as const;
export type MemoryReadAction = (typeof MEMORY_READ_ACTIONS)[number];

type MemoryReadToolInput = MemoryListInput &
  MemorySearchInput &
  MemoryGetInput & { action?: unknown };

export interface SemanticReadToolsParams {
  port: SemanticMemoryPort;
  resolveScope: () => MemoryScopeId;
  policy?: MemoryPolicy;
}

function hasAction(value: unknown): value is MemoryReadAction {
  return typeof value === 'string' && (MEMORY_READ_ACTIONS as readonly unknown[]).includes(value);
}

function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${MEMORY_READ_ACTIONS.join(', ')}. Use action "search" with query to find facts, "get" with id or key to read one in full, or "list" to inspect facts.`;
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

async function executeList(
  port: SemanticMemoryPort,
  resolveScope: () => MemoryScopeId,
  parsed: MemoryReadToolInput,
): Promise<unknown> {
  const records = await port.list(resolveScope(), {
    scope: parsed.scope,
    limit: parsed.limit,
    includeArchived: parsed.includeArchived === true,
  });
  return parsed.compact === true ? records.map(memorySummaryOf) : records.map(decorate);
}

async function executeGet(
  port: SemanticMemoryPort,
  resolveScope: () => MemoryScopeId,
  parsed: MemoryReadToolInput,
  policy: MemoryPolicy | undefined,
  ctx: { runId?: string } | undefined,
): Promise<unknown> {
  const target = targetOf(parsed);
  const touchAccess = policyFlag(policy?.accessTouchOnGet, DEFAULT_MEMORY_POLICY.accessTouchOnGet);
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
}

async function executeSearch(
  port: SemanticMemoryPort,
  resolveScope: () => MemoryScopeId,
  parsed: MemoryReadToolInput,
  policy: MemoryPolicy | undefined,
  ctx: { runId?: string } | undefined,
): Promise<unknown> {
  const query = parsed.query?.trim() ?? '';
  if (query === '') {
    throw new Error('query is empty');
  }
  const defaultK = policyNumber(policy?.searchDefaultK, DEFAULT_MEMORY_POLICY.searchDefaultK);
  const minScore =
    parsed.minScore ?? policyNumber(policy?.searchMinScore, DEFAULT_MEMORY_POLICY.searchMinScore);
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
  const emptyHint = policyFlag(policy?.searchEmptyHint, DEFAULT_MEMORY_POLICY.searchEmptyHint);
  if (results.length === 0 && emptyHint) {
    const promotedHint = await promotedHintOf(port, resolveScope(), parsed.scope, query);
    return { query, count: 0, results, hint: promotedHint ?? EMPTY_SEARCH_HINT };
  }
  return { query, count: results.length, results };
}

export function createSemanticReadTools(params: SemanticReadToolsParams): ToolDefinition[] {
  const { port, resolveScope, policy } = params;
  return [
    tool('memory_read', {
      group: 'memory',
      description:
        'Read curated semantic memory facts by action. ' +
        'action "search" (query; optional k, minScore, scope) returns the best matching facts as compact rows (id, key, size, updatedAt, accessCount, embedding state, first line). ' +
        'Promoted facts are hidden because they already live in agent instructions; when a search misses and the query matches a promoted fact, the hint points to it instead of retrying. ' +
        'Use action "get" with the returned key or id when you need the full text. Vector search is used when an embedding model is configured; otherwise ranking falls back to lexical match plus recency and access count. ' +
        'action "get" (id or key; optional scope) reads one fact in full — pass scope when a key exists in both session and long memory. ' +
        'action "list" (optional scope, limit, compact, includeArchived) lists curated facts; compact=true returns curation rows only (id, key, size, updatedAt, accessCount, embedding state, first line) instead of full texts — prefer it for hygiene work; archived, superseded, and promoted facts are hidden unless includeArchived is true.',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...MEMORY_READ_ACTIONS],
            description:
              'search = find facts by query; get = read one fact in full by id or key; list = list facts, full or compact.',
          },
          query: { type: 'string', description: 'search: search query' },
          k: {
            type: 'integer',
            minimum: 1,
            maximum: 50,
            description: 'search: max results, default from agent policy (10)',
          },
          minScore: {
            type: 'number',
            minimum: 0,
            maximum: 1,
            description: 'search: minimum cosine similarity, overrides agent policy',
          },
          id: { type: 'string', description: 'get: memory record id' },
          key: { type: 'string', description: 'get: memory record key' },
          scope: {
            type: 'string',
            enum: ['session', 'long'],
            description: 'search/list: filter by scope; get: scope for key lookup',
          },
          limit: { type: 'integer', minimum: 1, description: 'list: max rows' },
          compact: {
            type: 'boolean',
            description: 'list: return compact curation rows without full texts',
          },
          includeArchived: {
            type: 'boolean',
            description: 'list: include archived and superseded facts',
          },
        },
        required: ['action'],
        additionalProperties: false,
      },
      sideEffect: 'read',
      async execute(input, ctx) {
        const parsed = (input ?? {}) as MemoryReadToolInput;
        const action = parsed.action;
        if (!hasAction(action)) {
          throw new Error(invalidActionError(action));
        }
        if (action === 'list') {
          return executeList(port, resolveScope, parsed);
        }
        if (action === 'get') {
          return executeGet(port, resolveScope, parsed, policy, ctx);
        }
        return executeSearch(port, resolveScope, parsed, policy, ctx);
      },
    }),
  ];
}
